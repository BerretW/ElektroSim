import {
  CircuitProject,
  ComponentDefinition,
  ErcIssue,
  LogicLevel,
  SimulationSample,
  SimulationSnapshot,
} from '../types/circuit';
import { labAudioEngine } from './audioEngine';
import { evaluateGalInstance } from './galCompiler';
import { ComputedNetlist } from './netlist';
import { retroEngine } from './retro';

type CompiledScriptFn = (
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
  config: Record<string, unknown>,
  ctx: ScriptExecutionContext,
) => Record<string, LogicLevel> | undefined;

interface ScriptExecutionContext {
  instanceId: string;
  simTimeMs: number;
  tick: number;
  pass: number;
  audio: typeof labAudioEngine;
  retro: typeof retroEngine;
  runUserScript: (
    userCode: string,
    inputs: Record<string, LogicLevel>,
    state: Record<string, unknown>,
    config: Record<string, unknown>,
  ) => Record<string, LogicLevel>;
}

const scriptCache = new Map<string, CompiledScriptFn | { error: string }>();

function compileScript(source: string): CompiledScriptFn | { error: string } {
  const cached = scriptCache.get(source);
  if (cached) return cached;
  try {
    // eslint-disable-next-line no-new-func
    const fn = new Function('inputs', 'state', 'config', 'ctx', source) as CompiledScriptFn;
    scriptCache.set(source, fn);
    return fn;
  } catch (err) {
    const res = { error: err instanceof Error ? err.message : 'Chyba syntaxe skriptu' };
    scriptCache.set(source, res);
    return res;
  }
}

export interface SimulationStepOptions {
  mode: 'schematic' | 'perfboard';
  requireBoardPower?: boolean;
}

export class CircuitSimulator {
  private instanceStates = new Map<string, Record<string, unknown>>();
  private drivenPinOutputs = new Map<string, LogicLevel>();
  private tick = 0;
  private simTimeMs = 0;
  private samples: SimulationSample[] = [];
  private readonly maxSamples = 640;

  public reset(): void {
    this.instanceStates.clear();
    this.drivenPinOutputs.clear();
    this.tick = 0;
    this.simTimeMs = 0;
    this.samples = [];
    labAudioEngine.silenceAll();
  }

  public getSamples(): SimulationSample[] {
    return this.samples;
  }

  public step(
    project: CircuitProject,
    compMap: Map<string, ComponentDefinition>,
    netlist: ComputedNetlist,
    dtMs: number,
    options: SimulationStepOptions = { mode: 'schematic', requireBoardPower: false },
  ): SimulationSnapshot {
    this.tick++;
    this.simTimeMs += dtMs;

    const isPerfboard = options.mode === 'perfboard';
    const requireBoardPower = Boolean(isPerfboard && options.requireBoardPower);

    const activeIds = new Set(project.components.map((c) => c.instanceId));
    for (const key of this.instanceStates.keys()) {
      if (!activeIds.has(key)) this.instanceStates.delete(key);
    }
    labAudioEngine.clearDeletedInstances(activeIds);

    // Identify pins that actually participate in a physical multi-pin connection on the board
    const physicallyConnectedPins = new Set<string>();
    if (isPerfboard) {
      for (const net of netlist.nets) {
        if (net.pins.length >= 2) {
          for (const p of net.pins) {
            physicallyConnectedPins.add(`${p.instanceId}:${p.pinId}`);
          }
        }
      }
    }

    const pinLevels: Record<string, LogicLevel> = {};
    const netLevels: Record<string, LogicLevel> = {};
    const ercIssues: ErcIssue[] = [];

    // Helper: resolve nets from currently driven pin outputs
    const resolveNets = (collectErc: boolean) => {
      for (const net of netlist.nets) {
        let sawHigh = false;
        let sawLow = false;
        for (const p of net.pins) {
          const pKey = `${p.instanceId}:${p.pinId}`;
          const out = this.drivenPinOutputs.get(pKey);
          if (out === '1') sawHigh = true;
          else if (out === '0') sawLow = true;
        }
        let resolved: LogicLevel = 'Z';
        if (sawHigh && sawLow) {
          resolved = 'X';
          if (collectErc) {
            ercIssues.push({
              id: `erc:${net.id}`,
              severity: 'error',
              netName: net.name,
              message: `Kolize sběrnice na uzlu ${net.name} (současně buzeno H i L)`,
            });
          }
        } else if (sawHigh) {
          resolved = '1';
        } else if (sawLow) {
          resolved = '0';
        }
        netLevels[net.id] = resolved;
        for (const p of net.pins) {
          pinLevels[`${p.instanceId}:${p.pinId}`] = resolved;
        }
      }
    };

    // Perform 5 propagation passes per tick so Clock -> CPU -> Decoder -> Memory Release -> Peripheral Latch settles cleanly
    const passes = 5;
    for (let pass = 0; pass < passes; pass++) {
      resolveNets(false);

      const nextDriven = new Map<string, LogicLevel>();

      for (const inst of project.components) {
        const def = compMap.get(inst.defId);
        if (!def) continue;

        let st = this.instanceStates.get(inst.instanceId);
        if (!st) {
          st = {};
          this.instanceStates.set(inst.instanceId, st);
        }

        const inputs: Record<string, LogicLevel> = {};
        for (const pin of def.pins) {
          const pKey = `${inst.instanceId}:${pin.id}`;
          inputs[pin.id] = pinLevels[pKey] ?? 'Z';
        }

        // Strict perfboard physical-wire isolation:
        // Unwired ICs, displays, sound chips, and modules stay completely idle (Hi-Z / dark / silent)
        // until at least one physical wire connects them to another component on the board.
        if (isPerfboard && def.category !== 'inputs') {
          const hasPhysicalWire = def.pins.some((p) =>
            physicallyConnectedPins.has(`${inst.instanceId}:${p.id}`),
          );
          if (!hasPhysicalWire) {
            const idleState: Record<string, unknown> = {
              _boardDisconnected: true,
              _boardUnpowered: false,
            };
            this.instanceStates.set(inst.instanceId, idleState);
            labAudioEngine.silenceInstance(inst.instanceId);
            continue;
          }

          if (requireBoardPower) {
            const vccPin = def.pins.find((p) => p.direction === 'power');
            const gndPin = def.pins.find((p) => p.direction === 'gnd');
            if (vccPin && gndPin) {
              const powered = inputs[vccPin.id] === '1' && inputs[gndPin.id] === '0';
              if (!powered) {
                const unpoweredState: Record<string, unknown> = {
                  _boardDisconnected: false,
                  _boardUnpowered: true,
                };
                this.instanceStates.set(inst.instanceId, unpoweredState);
                labAudioEngine.silenceInstance(inst.instanceId);
                continue;
              }
            }
          }

          st._boardDisconnected = false;
          st._boardUnpowered = false;
        } else {
          st._boardDisconnected = false;
          st._boardUnpowered = false;
        }

        let outputs: Record<string, LogicLevel> = {};

        if (def.behavior.kind === 'gal') {
          const equations = String(
            inst.config.equations ?? def.behavior.defaultConfig?.equations ?? '',
          );
          const device = String(
            inst.config.device ?? def.behavior.defaultConfig?.device ?? 'GAL16V8',
          );
          outputs = evaluateGalInstance(equations, device, inputs, st);
        } else if (def.behavior.kind === 'script' && def.behavior.script) {
          const compiled = compileScript(def.behavior.script);
          if (typeof compiled === 'function') {
            const ctx: ScriptExecutionContext = {
              instanceId: inst.instanceId,
              simTimeMs: this.simTimeMs,
              tick: this.tick,
              pass,
              audio: labAudioEngine,
              retro: retroEngine,
              runUserScript: (userCode, uInputs, uState, uConfig) => {
                // Only advance stateful MCU script on pass 0 to avoid triple-stepping per tick
                if (pass > 0 && uState._lastMcuOut) {
                  return uState._lastMcuOut as Record<string, LogicLevel>;
                }
                const uFn = compileScript(userCode);
                if (typeof uFn === 'function') {
                  try {
                    const res = uFn(uInputs, uState, uConfig, ctx) ?? {};
                    uState._scriptError = null;
                    uState._lastMcuOut = res;
                    return res;
                  } catch (err) {
                    uState._scriptError = err instanceof Error ? err.message : 'Chyba běhu skriptu';
                    return {};
                  }
                } else {
                  uState._scriptError = uFn.error;
                  return {};
                }
              },
            };

            try {
              const res = compiled(inputs, st, inst.config, ctx);
              if (res && typeof res === 'object') {
                outputs = res;
              }
            } catch (err) {
              st._runtimeError = err instanceof Error ? err.message : 'Chyba simulace';
            }
          } else {
            st._runtimeError = compiled.error;
          }
        }

        for (const [pinId, level] of Object.entries(outputs)) {
          if (level === '0' || level === '1') {
            nextDriven.set(`${inst.instanceId}:${pinId}`, level);
          }
        }
      }

      this.drivenPinOutputs = nextDriven;
    }

    resolveNets(true);

    // Record sample into ring buffer for Oscilloscope & Logic Analyzer
    const readTarget = (target: string | null): LogicLevel => {
      if (!target) return 'Z';
      if (target.startsWith('net:')) {
        const netName = target.slice(4).toUpperCase();
        const found = netlist.nets.find((n) => n.name.toUpperCase() === netName);
        return found ? netLevels[found.id] ?? 'Z' : 'Z';
      }
      return pinLevels[target] ?? 'Z';
    };

    const sample: SimulationSample = {
      timeMs: this.simTimeMs,
      scopeValues: project.scopeProbes.map((p) => (p.enabled ? readTarget(p.target) : 'Z')),
      analyzerValues: project.analyzerChannels.map((c) => (c.enabled ? readTarget(c.target) : 'Z')),
    };
    this.samples.push(sample);
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }

    // Snapshot shallow copy of instance states for UI components
    const statesCopy: Record<string, Record<string, unknown>> = {};
    for (const [id, st] of this.instanceStates.entries()) {
      statesCopy[id] = { ...st };
    }

    return {
      tick: this.tick,
      simTimeMs: this.simTimeMs,
      pinLevels,
      netLevels,
      instanceStates: statesCopy,
      soundStates: labAudioEngine.getSoundStates(),
      ercIssues,
    };
  }
}
