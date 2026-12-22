import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Cpu,
  HardDrive,
  RotateCw,
  Send,
  Terminal,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  CircuitProject,
  ComponentDefinition,
  ComponentInstance,
  SimulationSnapshot,
} from '../types/circuit';
import { ComputedNetlist } from '../engine/netlist';
import { compileGalEquations } from '../engine/galCompiler';
import { logicLevelGlyph, logicLevelTextColor } from './WidgetVisuals';
import {
  CpuDebugState,
  MemoryDebugState,
  UartDebugState,
} from '../engine/retro/busHelpers';
import { ROM_PRESET_LIST } from '../data/retroComponents';

interface ComponentInspectorProps {
  project: CircuitProject;
  compMap: Map<string, ComponentDefinition>;
  netlist: ComputedNetlist;
  snapshot: SimulationSnapshot | null;
  simMode: 'schematic' | 'perfboard';
  selectedType: 'component' | 'wire' | 'label' | 'junction' | 'boardWire' | null;
  selectedId: string | null;
  onUpdateComponentConfig: (instanceId: string, patch: Record<string, unknown>) => void;
  onRenameComponent: (instanceId: string, designator: string) => void;
  onRotateSelected: () => void;
  onDeleteSelected: () => void;
  onOpenInJsonStudio: (defId: string) => void;
  onAttachScopePin: (target: string, label: string) => void;
  onAttachAnalyzerPin: (target: string, label: string) => void;
}

export const ComponentInspector: React.FC<ComponentInspectorProps> = ({
  project,
  compMap,
  netlist,
  snapshot,
  simMode,
  selectedType,
  selectedId,
  onUpdateComponentConfig,
  onRenameComponent,
  onRotateSelected,
  onDeleteSelected,
  onOpenInJsonStudio,
  onAttachScopePin,
  onAttachAnalyzerPin,
}) => {
  const [tab, setTab] = useState<'component' | 'netlist'>('component');
  const [galDraft, setGalDraft] = useState('');
  const [mcuDraft, setMcuDraft] = useState('');
  const [romDraft, setRomDraft] = useState('');
  const [romBaseDraft, setRomBaseDraft] = useState('8000');
  const [uartInput, setUartInput] = useState('');
  const [appliedNotice, setAppliedNotice] = useState<string | null>(null);
  const uartLogRef = useRef<HTMLPreElement | null>(null);

  const selectedInst: ComponentInstance | null =
    selectedType === 'component' && selectedId
      ? project.components.find((c) => c.instanceId === selectedId) ?? null
      : null;

  const selectedDef: ComponentDefinition | null = selectedInst
    ? compMap.get(selectedInst.defId) ?? null
    : null;

  useEffect(() => {
    if (selectedInst && selectedDef?.behavior.kind === 'gal') {
      setGalDraft(
        String(selectedInst.config.equations ?? selectedDef.behavior.defaultConfig?.equations ?? ''),
      );
      setTab('component');
    } else if (selectedInst && selectedInst.defId === 'atmega328p') {
      setMcuDraft(
        String(
          selectedInst.config.userScript ?? selectedDef?.behavior.defaultConfig?.userScript ?? '',
        ),
      );
      setTab('component');
    } else if (selectedInst && (selectedInst.defId === 'rom_28c256' || selectedInst.defId === 'mem_68k_16')) {
      setRomDraft(
        String(
          selectedInst.config.hexImage ?? selectedDef?.behavior.defaultConfig?.hexImage ?? '',
        ),
      );
      const baseNum = Number(
        selectedInst.config.baseAddr ?? selectedDef?.behavior.defaultConfig?.baseAddr ?? 0x8000,
      );
      setRomBaseDraft(baseNum.toString(16).toUpperCase().padStart(4, '0'));
      setTab('component');
    } else if (selectedInst) {
      setTab('component');
    }
  }, [selectedInst?.instanceId]);

  const galCompilePreview =
    selectedInst && selectedDef?.behavior.kind === 'gal'
      ? compileGalEquations(
          galDraft,
          selectedDef.id === 'gal22v10'
            ? ['IO0', 'IO1', 'IO2', 'IO3', 'IO4', 'IO5', 'IO6', 'IO7', 'IO8', 'IO9']
            : ['IO0', 'IO1', 'IO2', 'IO3', 'IO4', 'IO5', 'IO6', 'IO7'],
        )
      : null;

  const soundState = selectedInst ? snapshot?.soundStates[selectedInst.instanceId] : undefined;
  const instState = selectedInst ? snapshot?.instanceStates[selectedInst.instanceId] ?? {} : {};
  const cpuDebug = instState._cpuDebug as CpuDebugState | undefined;
  const uartDebug = instState._uartDebug as UartDebugState | undefined;
  const memDebug = instState._memDebug as MemoryDebugState | undefined;

  useEffect(() => {
    if (uartLogRef.current) {
      uartLogRef.current.scrollTop = uartLogRef.current.scrollHeight;
    }
  }, [uartDebug?.txLog]);

  const handleSendUart = () => {
    if (!selectedInst || !uartInput.trim()) return;
    onUpdateComponentConfig(selectedInst.instanceId, {
      _rxSeq: Date.now(),
      _rxPayload: `${uartInput}\r`,
    });
    setUartInput('');
  };

  return (
    <aside className="w-[310px] border-l border-slate-800 bg-[#0B0E17] flex flex-col shrink-0 min-h-0">
      {/* Tabs */}
      <div className="h-9 px-2 flex items-center gap-1 border-b border-slate-800 bg-[#0F1421] shrink-0">
        <button
          onClick={() => setTab('component')}
          className={`flex-1 py-1 text-xs font-medium rounded transition-colors ${
            tab === 'component'
              ? 'bg-slate-800 text-slate-100'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Inspektor prvku
        </button>
        <button
          onClick={() => setTab('netlist')}
          className={`flex-1 py-1 text-xs font-medium rounded transition-colors ${
            tab === 'netlist'
              ? 'bg-slate-800 text-slate-100'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Uzly ({netlist.nets.filter((n) => n.pins.length > 1).length})
        </button>
      </div>

      {/* Active Simulation Domain Indicator */}
      <div className="px-3 py-1.5 border-b border-slate-800/80 bg-[#07090E] text-[10.5px] font-mono flex items-center justify-between shrink-0">
        <span className="text-slate-500">Doména simulace</span>
        <span className={simMode === 'perfboard' ? 'text-emerald-300' : 'text-cyan-300'}>
          {simMode === 'perfboard' ? 'Deska (pouze dráty)' : 'Schéma'}
        </span>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {tab === 'component' && (
          <>
            {!selectedInst || !selectedDef ? (
              <div className="py-10 text-center space-y-2">
                <Cpu className="w-7 h-7 text-slate-600 mx-auto" />
                <p className="text-xs text-slate-400 leading-relaxed">
                  Klikněte na libovolnou součástku ve schématu nebo na desce 30×30 pro zobrazení
                  stavů pinů, konfiguraci GAL rovnic, skriptu ATmega328P nebo registrů zvukových
                  čipů.
                </p>
                {selectedType && selectedId && (
                  <button
                    onClick={onDeleteSelected}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded hover:bg-rose-500/20"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Smazat vybraný prvek
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Component Identity Header */}
                <div className="space-y-2 pb-3 border-b border-slate-800">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-100 truncate">
                        {selectedDef.name}
                      </h3>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                        {selectedDef.package} · {selectedDef.pins.length} pinů
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={onRotateSelected}
                        className="p-1.5 text-slate-300 hover:text-cyan-300 bg-slate-900 border border-slate-800 rounded"
                        title="Otočit o 90° (R)"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={onDeleteSelected}
                        className="p-1.5 text-slate-300 hover:text-rose-400 bg-slate-900 border border-slate-800 rounded"
                        title="Smazat (Del)"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-slate-400 leading-relaxed">
                    {selectedDef.description}
                  </p>

                  <div className="flex items-center gap-2 pt-1">
                    <label className="text-[11px] text-slate-400">Označení:</label>
                    <input
                      type="text"
                      value={selectedInst.designator}
                      onChange={(e) => onRenameComponent(selectedInst.instanceId, e.target.value)}
                      className="w-24 bg-[#07090E] border border-slate-700 rounded px-2 py-0.5 text-xs font-mono text-cyan-300 focus:outline-none focus:border-cyan-500"
                    />
                    <button
                      onClick={() => onOpenInJsonStudio(selectedDef.id)}
                      className="ml-auto flex items-center gap-1 text-[11px] text-cyan-400 hover:text-cyan-300 font-medium"
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      JSON API
                    </button>
                  </div>

                  {simMode === 'perfboard' && Boolean(instState._boardDisconnected) && (
                    <div className="p-2 rounded bg-slate-900/90 border border-slate-700 text-[11px] font-mono text-slate-300 leading-snug">
                      Součástka nemá na desce žádné fyzické dráty — výstupy jsou v Hi-Z (neaktivní).
                    </div>
                  )}

                  {simMode === 'perfboard' && Boolean(instState._boardUnpowered) && (
                    <div className="p-2 rounded bg-rose-950/30 border border-rose-500/40 text-[11px] font-mono text-rose-300 leading-snug">
                      Bez napájení na desce — propojte fyzicky VCC (+5V) a GND.
                    </div>
                  )}
                </div>

                {/* Contextual Controls: Clock / NE555 / Buzzer */}
                {(selectedDef.id === 'clock_gen' ||
                  selectedDef.id === 'mod_ne555' ||
                  selectedDef.id === 'piezo_buzzer') && (
                  <div className="space-y-2 pb-3 border-b border-slate-800">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">Frekvence</span>
                      <span className="font-mono text-cyan-300 tabular-nums">
                        {Number(selectedInst.config.freqHz ?? 2)} Hz
                      </span>
                    </div>
                    <input
                      type="range"
                      min={selectedDef.id === 'piezo_buzzer' ? 120 : 0.5}
                      max={selectedDef.id === 'piezo_buzzer' ? 2400 : 20}
                      step={selectedDef.id === 'piezo_buzzer' ? 20 : 0.5}
                      value={Number(selectedInst.config.freqHz ?? 2)}
                      onChange={(e) =>
                        onUpdateComponentConfig(selectedInst.instanceId, {
                          freqHz: Number(e.target.value),
                        })
                      }
                      className="w-full accent-cyan-500"
                    />
                    {selectedDef.id === 'clock_gen' && (
                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedInst.config.enabled !== false}
                          onChange={(e) =>
                            onUpdateComponentConfig(selectedInst.instanceId, {
                              enabled: e.target.checked,
                            })
                          }
                          className="accent-cyan-500"
                        />
                        Generátor aktivní
                      </label>
                    )}
                    {selectedDef.id === 'mod_ne555' && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-slate-400">Střída (Duty Cycle)</span>
                          <span className="font-mono text-slate-200 tabular-nums">
                            {Number(selectedInst.config.dutyCycle ?? 50)} %
                          </span>
                        </div>
                        <input
                          type="range"
                          min={10}
                          max={90}
                          step={5}
                          value={Number(selectedInst.config.dutyCycle ?? 50)}
                          onChange={(e) =>
                            onUpdateComponentConfig(selectedInst.instanceId, {
                              dutyCycle: Number(e.target.value),
                            })
                          }
                          className="w-full accent-cyan-500"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Push Button polarity config */}
                {selectedDef.id === 'push_button' && (
                  <div className="space-y-2 pb-3 border-b border-slate-800">
                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedInst.config.activeLow)}
                        onChange={(e) =>
                          onUpdateComponentConfig(selectedInst.instanceId, {
                            activeLow: e.target.checked,
                          })
                        }
                        className="accent-cyan-500"
                      />
                      Režim Active-Low (stisk = 0, pro /CLR a /RST)
                    </label>
                  </div>
                )}

                {/* 74HCT138 output polarity */}
                {selectedDef.id === '74hct138' && (
                  <div className="space-y-2 pb-3 border-b border-slate-800">
                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedInst.config.activeHighMode)}
                        onChange={(e) =>
                          onUpdateComponentConfig(selectedInst.instanceId, {
                            activeHighMode: e.target.checked,
                          })
                        }
                        className="accent-cyan-500"
                      />
                      Aktivní výstup HIGH (pro přímé buzení LED baru)
                    </label>
                  </div>
                )}

                {/* GAL16V8 / GAL22V10 Equation Editor */}
                {selectedDef.behavior.kind === 'gal' && (
                  <div className="space-y-2 pb-3 border-b border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-amber-300">
                        Rovnice {selectedDef.shortName} (CUPL / Boolean)
                      </span>
                      <span className="text-[10.5px] font-mono text-slate-400">
                        {galCompilePreview?.result.summary}
                      </span>
                    </div>
                    <textarea
                      value={galDraft}
                      onChange={(e) => setGalDraft(e.target.value)}
                      rows={9}
                      spellCheck={false}
                      className="w-full bg-[#07090E] border border-slate-700 rounded p-2 text-[11px] font-mono text-slate-200 leading-relaxed focus:outline-none focus:border-amber-500"
                    />
                    {galCompilePreview && galCompilePreview.result.errors.length > 0 && (
                      <div className="space-y-1 text-[11px] font-mono text-rose-400 bg-rose-950/30 border border-rose-500/30 rounded p-2">
                        {galCompilePreview.result.errors.map((err, i) => (
                          <div key={i}>
                            Řádek {err.line}: {err.message}
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono text-slate-500">
                        ! NOT · &amp; AND · | OR · ^ XOR · .D FF
                      </span>
                      <button
                        onClick={() => {
                          onUpdateComponentConfig(selectedInst.instanceId, { equations: galDraft });
                          setAppliedNotice('GAL naprogramován');
                          setTimeout(() => setAppliedNotice(null), 1600);
                        }}
                        disabled={Boolean(galCompilePreview?.result.errors.length)}
                        className="px-2.5 py-1 text-xs font-medium bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-slate-950 rounded"
                      >
                        Nahrát do GAL
                      </button>
                    </div>
                    {appliedNotice && (
                      <div className="text-[11px] text-emerald-400 font-mono">{appliedNotice}</div>
                    )}
                  </div>
                )}

                {/* ATmega328P Live Script Editor */}
                {selectedDef.id === 'atmega328p' && (
                  <div className="space-y-2 pb-3 border-b border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-purple-300">
                        ATmega328P Real-Time Skript
                      </span>
                      <span className="text-[10.5px] font-mono text-slate-400">
                        Tempo: {Number(selectedInst.config.tempoTicks ?? 16)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={6}
                      max={40}
                      step={2}
                      value={Number(selectedInst.config.tempoTicks ?? 16)}
                      onChange={(e) =>
                        onUpdateComponentConfig(selectedInst.instanceId, {
                          tempoTicks: Number(e.target.value),
                        })
                      }
                      className="w-full accent-purple-500"
                    />
                    <textarea
                      value={mcuDraft}
                      onChange={(e) => setMcuDraft(e.target.value)}
                      rows={10}
                      spellCheck={false}
                      className="w-full bg-[#07090E] border border-slate-700 rounded p-2 text-[11px] font-mono text-slate-200 leading-relaxed focus:outline-none focus:border-purple-500"
                    />
                    {typeof instState._scriptError === 'string' && instState._scriptError && (
                      <div className="text-[11px] font-mono text-rose-400 bg-rose-950/30 border border-rose-500/30 rounded p-2">
                        {instState._scriptError}
                      </div>
                    )}
                    <div className="flex justify-end">
                      <button
                        onClick={() => {
                          onUpdateComponentConfig(selectedInst.instanceId, { userScript: mcuDraft });
                          setAppliedNotice('Firmware nahrán');
                          setTimeout(() => setAppliedNotice(null), 1600);
                        }}
                        className="px-2.5 py-1 text-xs font-medium bg-purple-600 hover:bg-purple-500 text-white rounded"
                      >
                        Nahrát skript
                      </button>
                    </div>
                  </div>
                )}

                {/* SN76489AN / SAA1099 Real-Time Audio Register Telemetry */}
                {soundState && (
                  <div className="space-y-2 pb-3 border-b border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                        <Volume2 className="w-3.5 h-3.5" />
                        Zvukové kanály (Web Audio)
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">
                        CMD: {soundState.lastCommandHex ?? '--'}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {soundState.channels.map((ch) => (
                        <div key={ch.name} className="space-y-0.5">
                          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                            <span className={ch.active ? 'text-emerald-300' : 'text-slate-500'}>
                              {ch.name}
                            </span>
                            <span className="text-slate-300">
                              {ch.active ? `${ch.freqHz} Hz` : 'MUTE'}
                            </span>
                          </div>
                          <div className="h-1.5 bg-slate-900 rounded overflow-hidden">
                            <div
                              className="h-full bg-emerald-500 transition-all duration-75"
                              style={{ width: `${Math.round(ch.volume * 100)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Live Retro CPU Register & Bus Monitor */}
                {cpuDebug && (
                  <div className="space-y-2 pb-3 border-b border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-sky-300">
                        <Cpu className="w-3.5 h-3.5" />
                        CPU Monitor · {cpuDebug.arch}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-mono rounded border ${
                          cpuDebug.halted
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                            : 'bg-sky-500/10 text-sky-300 border-sky-500/30'
                        }`}
                      >
                        {cpuDebug.busOp}
                      </span>
                    </div>

                    <div className="p-2 rounded bg-[#07090E] border border-slate-800 space-y-1 font-mono text-[11px] tabular-nums">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">PC:</span>
                        <span className="text-cyan-300 font-semibold">{cpuDebug.pc}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-400 shrink-0">Instrukce:</span>
                        <span className="text-amber-300 truncate">{cpuDebug.lastInstr}</span>
                      </div>
                      <div className="flex items-center justify-between text-[10.5px] pt-0.5 border-t border-slate-800/80">
                        <span className="text-slate-500">
                          BUS {cpuDebug.busAddr} · D={cpuDebug.busData}
                        </span>
                        <span className="text-slate-400">{cpuDebug.cycles} taktů</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-1 font-mono text-[11px] tabular-nums">
                      {cpuDebug.registers.map((reg) => (
                        <div
                          key={reg.name}
                          className="flex items-center justify-between px-2 py-1 rounded bg-[#0F1421] border border-slate-800/80"
                        >
                          <span className="text-slate-400">{reg.name}</span>
                          <span className="text-slate-100 font-semibold">{reg.value}</span>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center justify-between px-2 py-1 rounded bg-[#07090E] border border-slate-800/80 text-[10.5px] font-mono">
                      <span className="text-slate-500">FLAGS</span>
                      <span className="text-emerald-300 tracking-wider">{cpuDebug.flags}</span>
                    </div>
                  </div>
                )}

                {/* Interactive UART Serial Terminal (6551 / Z80 SIO / 6850 / 8251 / Z180 ASCI0) */}
                {uartDebug && (
                  <div className="space-y-2 pb-3 border-b border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                        <Terminal className="w-3.5 h-3.5" />
                        Sériový terminál
                      </span>
                      <span className="text-[10.5px] font-mono text-slate-400 tabular-nums">
                        ST {uartDebug.statusHex} · RX:{uartDebug.rxQueueLen}
                      </span>
                    </div>

                    <pre
                      ref={uartLogRef}
                      className="h-28 overflow-y-auto p-2 rounded bg-[#04070B] border border-emerald-500/30 font-mono text-[11px] text-emerald-300 leading-snug whitespace-pre-wrap break-all select-text"
                    >
                      {uartDebug.txLog || 'Čekám na TX znaky z CPU...'}
                    </pre>

                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={uartInput}
                        onChange={(e) => setUartInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSendUart();
                          }
                        }}
                        placeholder="Odeslat znaky do RX (Enter)..."
                        className="flex-1 min-w-0 bg-[#07090E] border border-slate-700 rounded px-2 py-1 text-[11px] font-mono text-slate-200 focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        onClick={handleSendUart}
                        disabled={!uartInput.trim()}
                        className="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-slate-950 rounded text-[11px] font-semibold flex items-center gap-1 shrink-0"
                        title="Odeslat do RX fronty UART"
                      >
                        <Send className="w-3 h-3" />
                        RX
                      </button>
                    </div>
                  </div>
                )}

                {/* ROM Hex Editor & Preset Loader + Live RAM Viewer */}
                {(selectedDef.id === 'rom_28c256' ||
                  selectedDef.id === 'mem_68k_16' ||
                  selectedDef.id === 'ram_62256') && (
                  <div className="space-y-2 pb-3 border-b border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                        <HardDrive className="w-3.5 h-3.5" />
                        {memDebug?.chip ?? selectedDef.shortName}
                      </span>
                      {memDebug && (
                        <span className="text-[10.5px] font-mono text-slate-400 tabular-nums">
                          {memDebug.lastOp} {memDebug.lastAddr}={memDebug.lastData}
                        </span>
                      )}
                    </div>

                    {(selectedDef.id === 'rom_28c256' || selectedDef.id === 'mem_68k_16') && (
                      <>
                        <div className="flex items-center gap-1.5">
                          <select
                            defaultValue=""
                            onChange={(e) => {
                              const preset = ROM_PRESET_LIST.find((p) => p.id === e.target.value);
                              if (!preset) return;
                              setRomDraft(preset.hexImage);
                              setRomBaseDraft(
                                preset.baseAddr.toString(16).toUpperCase().padStart(4, '0'),
                              );
                              onUpdateComponentConfig(selectedInst.instanceId, {
                                hexImage: preset.hexImage,
                                ...(selectedDef.id === 'rom_28c256'
                                  ? { baseAddr: preset.baseAddr }
                                  : {}),
                              });
                              setAppliedNotice(`Načten preset: ${preset.label}`);
                              setTimeout(() => setAppliedNotice(null), 1800);
                            }}
                            className="flex-1 bg-[#07090E] border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-amber-500"
                          >
                            <option value="">-- Načíst ROM preset --</option>
                            {ROM_PRESET_LIST.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.label}
                              </option>
                            ))}
                          </select>
                          {selectedDef.id === 'rom_28c256' && (
                            <div className="flex items-center gap-1 shrink-0">
                              <span className="text-[10.5px] font-mono text-slate-500">$</span>
                              <input
                                type="text"
                                value={romBaseDraft}
                                onChange={(e) => setRomBaseDraft(e.target.value.toUpperCase())}
                                className="w-16 bg-[#07090E] border border-slate-700 rounded px-1.5 py-1 text-[11px] font-mono text-amber-300 focus:outline-none focus:border-amber-500"
                                title="Bázová adresa ROM (HEX)"
                              />
                            </div>
                          )}
                        </div>

                        <textarea
                          value={romDraft}
                          onChange={(e) => setRomDraft(e.target.value)}
                          rows={7}
                          spellCheck={false}
                          className="w-full bg-[#07090E] border border-slate-700 rounded p-2 text-[10.5px] font-mono text-slate-200 leading-relaxed focus:outline-none focus:border-amber-500"
                        />

                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-mono text-slate-500">
                            Formát: ADRESA: XX YY ...
                          </span>
                          <button
                            onClick={() => {
                              const parsedBase = parseInt(romBaseDraft, 16);
                              onUpdateComponentConfig(selectedInst.instanceId, {
                                hexImage: romDraft,
                                ...(selectedDef.id === 'rom_28c256' && Number.isFinite(parsedBase)
                                  ? { baseAddr: parsedBase }
                                  : {}),
                              });
                              setAppliedNotice('ROM obraz nahrán');
                              setTimeout(() => setAppliedNotice(null), 1600);
                            }}
                            className="px-2.5 py-1 text-xs font-medium bg-amber-600 hover:bg-amber-500 text-slate-950 rounded"
                          >
                            Nahrát ROM
                          </button>
                        </div>
                        {appliedNotice && (
                          <div className="text-[11px] text-emerald-400 font-mono">
                            {appliedNotice}
                          </div>
                        )}
                      </>
                    )}

                    {memDebug && memDebug.previewLines.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[10.5px] font-mono text-slate-400">
                          {selectedDef.id === 'rom_28c256'
                            ? 'Náhled obsahu ROM:'
                            : 'Živý výpis RAM:'}
                        </div>
                        <pre className="p-2 rounded bg-[#07090E] border border-slate-800 font-mono text-[10px] text-cyan-200/90 leading-snug overflow-x-auto tabular-nums">
                          {memDebug.previewLines.join('\n')}
                        </pre>
                      </div>
                    )}
                  </div>
                )}

                {/* Live Pin State Table */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-300">
                    <span>Živé stavy pinů</span>
                    <span className="text-[10px] font-mono text-slate-500">Sonda: CH / LA</span>
                  </div>
                  <div className="border border-slate-800 rounded overflow-hidden">
                    <table className="w-full text-[11px] font-mono tabular-nums">
                      <thead>
                        <tr className="bg-[#0F1421] text-slate-400 border-b border-slate-800">
                          <th className="py-1 px-1.5 text-left font-normal">#</th>
                          <th className="py-1 px-1.5 text-left font-normal">Pin</th>
                          <th className="py-1 px-1.5 text-center font-normal">Stav</th>
                          <th className="py-1 px-1.5 text-right font-normal">Měřit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {selectedDef.pins.map((pin) => {
                          const pKey = `${selectedInst.instanceId}:${pin.id}`;
                          const lvl = snapshot?.pinLevels[pKey];
                          const lbl = `${selectedInst.designator}.${pin.name}`;
                          return (
                            <tr key={pin.id} className="hover:bg-slate-900/60">
                              <td className="py-1 px-1.5 text-slate-500">{pin.number}</td>
                              <td className="py-1 px-1.5 text-slate-200">{pin.name}</td>
                              <td
                                className="py-1 px-1.5 text-center font-semibold"
                                style={{ color: logicLevelTextColor(lvl) }}
                              >
                                {logicLevelGlyph(lvl)}
                              </td>
                              <td className="py-1 px-1.5 text-right space-x-1">
                                <button
                                  onClick={() => onAttachScopePin(pKey, lbl)}
                                  className="px-1 py-0.5 text-[10px] rounded bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/25"
                                  title="Připojit na osciloskop"
                                >
                                  OSC
                                </button>
                                <button
                                  onClick={() => onAttachAnalyzerPin(pKey, lbl)}
                                  className="px-1 py-0.5 text-[10px] rounded bg-amber-500/10 text-amber-300 hover:bg-amber-500/25"
                                  title="Připojit na logický analyzátor"
                                >
                                  LA
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {tab === 'netlist' && (
          <div className="space-y-4">
            {/* Perfboard Ratsnest Sync Summary */}
            <div className="p-2.5 bg-[#0F1421] border border-slate-800 rounded space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-200">
                  Propojení desky{' '}
                  {(() => {
                    const b = project.boardDefId ? compMap.get(project.boardDefId)?.boardSpec : undefined;
                    return `${b?.cols ?? 30}×${b?.rows ?? 30}`;
                  })()}
                </span>
                <span className="font-mono text-amber-300 tabular-nums">
                  {netlist.routedStats.routedPairs}/{netlist.routedStats.totalPairs}
                </span>
              </div>
              <div className="h-1.5 bg-slate-900 rounded overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{
                    width: `${
                      netlist.routedStats.totalPairs === 0
                        ? 100
                        : Math.round(
                            (netlist.routedStats.routedPairs / netlist.routedStats.totalPairs) *
                              100,
                          )
                    }%`,
                  }}
                />
              </div>
              <div className="text-[11px] text-slate-400">
                Zbývá {netlist.ratsnest.length} ratsnest spojů k vydrátování na desce.
              </div>
            </div>

            {/* ERC Issues */}
            {snapshot && snapshot.ercIssues.length > 0 ? (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-rose-400 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  ERC Kolize ({snapshot.ercIssues.length})
                </div>
                {snapshot.ercIssues.map((erc) => (
                  <div
                    key={erc.id}
                    className="p-2 text-[11px] font-mono text-rose-300 bg-rose-950/30 border border-rose-500/30 rounded"
                  >
                    {erc.message}
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-xs text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>ERC v pořádku — žádné kolize sběrnic</span>
              </div>
            )}

            {/* Netlist Table */}
            <div className="space-y-1">
              <div className="text-xs font-medium text-slate-300">
                {simMode === 'perfboard' ? 'Fyzické uzly drátů' : 'Aktivní uzly'} (
                {netlist.nets.filter((n) => n.pins.length > 1).length})
              </div>
              {netlist.nets.filter((n) => n.pins.length > 1).length === 0 ? (
                <div className="p-3 text-xs text-slate-500 border border-slate-800 rounded bg-[#07090E]">
                  {simMode === 'perfboard'
                    ? 'Na desce zatím nejsou fyzicky propojené piny drátem.'
                    : 'Ve schématu zatím nejsou propojené žádné uzly.'}
                </div>
              ) : (
                <div className="divide-y divide-slate-800/70 border border-slate-800 rounded">
                  {netlist.nets
                    .filter((n) => n.pins.length > 1)
                    .map((net) => {
                      const lvl = snapshot?.netLevels[net.id];
                      return (
                        <div key={net.id} className="p-2 space-y-0.5 hover:bg-slate-900/50">
                          <div className="flex items-center justify-between text-xs font-mono">
                            <span className="text-slate-200 font-medium">{net.name}</span>
                            <span style={{ color: logicLevelTextColor(lvl) }} className="font-bold">
                              {lvl === '1' ? 'H (1)' : lvl === '0' ? 'L (0)' : lvl === 'X' ? 'ERR (!)' : 'Hi-Z'}
                            </span>
                          </div>
                          <div className="text-[10.5px] font-mono text-slate-500 truncate">
                            {net.pins.map((p) => `${p.designator}.${p.pinName}`).join(', ')}
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
