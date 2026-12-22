import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  CircuitProject,
  ComponentDefinition,
  LogicLevel,
  SimulationSample,
} from '../types/circuit';

interface InstrumentsDockProps {
  project: CircuitProject;
  compMap: Map<string, ComponentDefinition>;
  simMode: 'schematic' | 'perfboard';
  samples: SimulationSample[];
  simTick: number;
  expanded: boolean;
  onToggleExpand: () => void;
  onUpdateScopeProbe: (
    channel: number,
    patch: Partial<CircuitProject['scopeProbes'][number]>,
  ) => void;
  onUpdateAnalyzerChannel: (
    channel: number,
    patch: Partial<CircuitProject['analyzerChannels'][number]>,
  ) => void;
}

function levelToVolts(lvl: LogicLevel | undefined): number {
  if (lvl === '1') return 5.0;
  if (lvl === '0') return 0.0;
  return 2.5; // Hi-Z / conflict midpoint
}

function estimateFrequencyHz(samples: SimulationSample[], chIdx: number): string {
  if (samples.length < 10) return '--';
  const edges: number[] = [];
  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1].scopeValues[chIdx];
    const curr = samples[i].scopeValues[chIdx];
    if (prev !== '1' && curr === '1') {
      edges.push(samples[i].timeMs);
    }
  }
  if (edges.length < 2) return 'DC';
  const dtAvg = (edges[edges.length - 1] - edges[0]) / (edges.length - 1);
  if (dtAvg <= 0) return '--';
  const hz = 1000 / dtAvg;
  return hz >= 1000 ? `${(hz / 1000).toFixed(2)} kHz` : `${hz.toFixed(1)} Hz`;
}

export const InstrumentsDock: React.FC<InstrumentsDockProps> = ({
  project,
  compMap,
  simMode,
  samples,
  simTick,
  expanded,
  onToggleExpand,
  onUpdateScopeProbe,
  onUpdateAnalyzerChannel,
}) => {
  const [activeTab, setActiveTab] = useState<'scope' | 'analyzer'>('scope');
  const [scopeFrozen, setScopeFrozen] = useState(false);
  const [timebaseSamples, setTimebaseSamples] = useState<number>(180);
  const [triggerCh, setTriggerCh] = useState<number>(0);
  const [triggerEdge, setTriggerEdge] = useState<'rising' | 'falling' | 'free'>('rising');
  const [laZoomSamples, setLaZoomSamples] = useState<number>(140);
  const [laHoverX, setLaHoverX] = useState<number | null>(null);

  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const laCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const frozenSamplesRef = useRef<SimulationSample[]>([]);
  useEffect(() => {
    setScopeFrozen(false);
    frozenSamplesRef.current = [];
  }, [simMode]);
  const displaySamples = scopeFrozen ? frozenSamplesRef.current : samples;

  // Build dropdown options of all available component pins
  const allPinTargets = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [];
    for (const inst of project.components) {
      const def = compMap.get(inst.defId);
      if (!def) continue;
      for (const pin of def.pins) {
        opts.push({
          value: `${inst.instanceId}:${pin.id}`,
          label: `${inst.designator}.${pin.name}`,
        });
      }
    }
    return opts;
  }, [project.components, compMap]);

  // Draw Virtual Oscilloscope
  useEffect(() => {
    if (!expanded || activeTab !== 'scope') return;
    const canvas = scopeCanvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;

    // Background
    ctx.fillStyle = '#05080F';
    ctx.fillRect(0, 0, w, h);

    // 10x8 Calibrated Graticule
    const cols = 10;
    const rows = 8;
    ctx.strokeStyle = '#111A2B';
    ctx.lineWidth = 1;
    for (let c = 1; c < cols; c++) {
      const x = Math.round((c / cols) * w) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let r = 1; r < rows; r++) {
      const y = Math.round((r / rows) * h) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Center crosshairs with tick marks
    ctx.strokeStyle = '#1E293B';
    ctx.beginPath();
    ctx.moveTo(0, h / 2 + 0.5);
    ctx.lineTo(w, h / 2 + 0.5);
    ctx.moveTo(w / 2 + 0.5, 0);
    ctx.lineTo(w / 2 + 0.5, h);
    ctx.stroke();

    if (displaySamples.length < 2) return;

    // Find trigger anchor inside recent samples
    const windowSize = Math.min(timebaseSamples, displaySamples.length);
    let endIdx = displaySamples.length - 1;
    if (triggerEdge !== 'free' && project.scopeProbes[triggerCh]?.enabled) {
      for (let i = displaySamples.length - 2; i >= Math.max(1, displaySamples.length - windowSize); i--) {
        const prev = displaySamples[i - 1].scopeValues[triggerCh];
        const curr = displaySamples[i].scopeValues[triggerCh];
        const isRise = prev !== '1' && curr === '1';
        const isFall = prev === '1' && curr !== '1';
        if ((triggerEdge === 'rising' && isRise) || (triggerEdge === 'falling' && isFall)) {
          endIdx = Math.min(displaySamples.length - 1, i + Math.floor(windowSize * 0.75));
          break;
        }
      }
    }
    const startIdx = Math.max(0, endIdx - windowSize + 1);
    const slice = displaySamples.slice(startIdx, endIdx + 1);
    if (slice.length < 2) return;

    const divH = h / rows;

    // Render 4 phosphor channels
    project.scopeProbes.forEach((probe, chIdx) => {
      if (!probe.enabled || !probe.target) return;
      const baseZeroY = h / 2 - probe.offsetDiv * divH;
      const pxPerVolt = divH / probe.voltsPerDiv;

      // Subtle glow pass
      ctx.save();
      ctx.strokeStyle = probe.color;
      ctx.lineWidth = 4;
      ctx.globalAlpha = 0.16;
      ctx.beginPath();
      slice.forEach((s, i) => {
        const x = (i / (slice.length - 1)) * w;
        const v = levelToVolts(s.scopeValues[chIdx]);
        const y = baseZeroY - v * pxPerVolt;
        if (i === 0) ctx.moveTo(x, y);
        else {
          const prevY = baseZeroY - levelToVolts(slice[i - 1].scopeValues[chIdx]) * pxPerVolt;
          ctx.lineTo(x, prevY);
          ctx.lineTo(x, y);
        }
      });
      ctx.stroke();

      // Sharp phosphor trace
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();

      // Ground marker tag on left edge
      ctx.fillStyle = probe.color;
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      ctx.fillText(`CH${chIdx + 1}`, 6, Math.max(12, Math.min(h - 6, baseZeroY - 4)));
    });
  }, [expanded, activeTab, displaySamples, simTick, project.scopeProbes, timebaseSamples, triggerCh, triggerEdge]);

  // Draw 16-Channel Logic Analyzer
  const activeLaChannels = useMemo(
    () => project.analyzerChannels.filter((c) => c.enabled && c.target),
    [project.analyzerChannels],
  );

  useEffect(() => {
    if (!expanded || activeTab !== 'analyzer') return;
    const canvas = laCanvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;
    const labelW = 92;
    const plotW = Math.max(10, w - labelW);

    ctx.fillStyle = '#05080F';
    ctx.fillRect(0, 0, w, h);

    // Label gutter background
    ctx.fillStyle = '#0B101D';
    ctx.fillRect(0, 0, labelW, h);
    ctx.strokeStyle = '#1E293B';
    ctx.beginPath();
    ctx.moveTo(labelW + 0.5, 0);
    ctx.lineTo(labelW + 0.5, h);
    ctx.stroke();

    const rows = Math.max(1, activeLaChannels.length);
    const rowH = Math.min(28, Math.max(18, h / rows));
    const slice = displaySamples.slice(-Math.min(laZoomSamples, displaySamples.length));

    activeLaChannels.forEach((ch, idx) => {
      const yTop = idx * rowH;
      const yBot = yTop + rowH;
      const yHigh = yTop + 4;
      const yLow = yBot - 4;
      const yMid = (yHigh + yLow) / 2;

      // Row divider
      ctx.strokeStyle = '#111A2B';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, yBot + 0.5);
      ctx.lineTo(w, yBot + 0.5);
      ctx.stroke();

      // Channel label
      ctx.fillStyle = ch.color;
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      ctx.fillText(`D${ch.channel}`, 8, yTop + rowH * 0.65);
      ctx.fillStyle = '#CBD5E1';
      ctx.font = '400 10px "IBM Plex Mono", monospace';
      ctx.fillText(ch.label.slice(0, 8), 32, yTop + rowH * 0.65);

      if (slice.length < 2) return;

      // Digital trace
      ctx.strokeStyle = ch.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      slice.forEach((s, i) => {
        const x = labelW + (i / (slice.length - 1)) * plotW;
        const lvl = s.analyzerValues[ch.channel];
        const y = lvl === '1' ? yHigh : lvl === '0' ? yLow : yMid;
        if (i === 0) ctx.moveTo(x, y);
        else {
          const prevLvl = slice[i - 1].analyzerValues[ch.channel];
          const prevY = prevLvl === '1' ? yHigh : prevLvl === '0' ? yLow : yMid;
          ctx.lineTo(x, prevY);
          ctx.lineTo(x, y);
        }
      });
      ctx.stroke();
    });

    // Hover crosshair & Bus HEX decoder
    if (laHoverX !== null && laHoverX >= labelW && slice.length >= 2) {
      const ratio = (laHoverX - labelW) / plotW;
      const sIdx = Math.max(0, Math.min(slice.length - 1, Math.round(ratio * (slice.length - 1))));
      const sample = slice[sIdx];
      const cx = labelW + (sIdx / (slice.length - 1)) * plotW;

      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, h);
      ctx.stroke();
      ctx.setLineDash([]);

      // Compute bus value from first 8 enabled analyzer channels
      let byteVal = 0;
      let bitStr = '';
      for (let b = 0; b < Math.min(8, activeLaChannels.length); b++) {
        const ch = activeLaChannels[b];
        const isHi = sample.analyzerValues[ch.channel] === '1';
        if (isHi) byteVal |= 1 << b;
        bitStr = (isHi ? '1' : '0') + bitStr;
      }
      const hudText = `t=${sample.timeMs.toFixed(0)}ms  HEX:0x${byteVal
        .toString(16)
        .toUpperCase()
        .padStart(2, '0')}  BIN:${bitStr}`;
      const boxW = Math.min(plotW - 12, hudText.length * 6.8 + 16);
      const boxX = cx + boxW + 10 < w ? cx + 8 : cx - boxW - 8;
      ctx.fillStyle = 'rgba(11, 14, 23, 0.94)';
      ctx.fillRect(boxX, 6, boxW, 22);
      ctx.strokeStyle = '#F59E0B';
      ctx.strokeRect(boxX, 6, boxW, 22);
      ctx.fillStyle = '#FDE68A';
      ctx.font = '500 10.5px "IBM Plex Mono", monospace';
      ctx.fillText(hudText, boxX + 8, 20);
    }
  }, [expanded, activeTab, displaySamples, simTick, activeLaChannels, laZoomSamples, laHoverX]);

  return (
    <section
      className={`border-t border-slate-800 bg-[#0B0E17] flex flex-col shrink-0 transition-all ${
        expanded ? 'h-[248px]' : 'h-9'
      }`}
    >
      {/* Instrument Dock Header Bar */}
      <div className="h-9 px-3 flex items-center justify-between border-b border-slate-800/80 bg-[#0F1421] shrink-0">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 bg-[#07090E] p-0.5 rounded border border-slate-800">
            <button
              onClick={() => {
                setActiveTab('scope');
                if (!expanded) onToggleExpand();
              }}
              className={`px-2.5 py-0.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                activeTab === 'scope'
                  ? 'bg-cyan-600/25 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Virtuální osciloskop (4 CH)
            </button>
            <button
              onClick={() => {
                setActiveTab('analyzer');
                if (!expanded) onToggleExpand();
              }}
              className={`px-2.5 py-0.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                activeTab === 'analyzer'
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Logický analyzátor ({activeLaChannels.length}/16)
            </button>
          </div>

          {expanded && activeTab === 'scope' && (
            <div className="hidden lg:flex items-center gap-3 ml-2 text-xs font-mono text-slate-400 tabular-nums">
              <label className="flex items-center gap-1.5">
                <span>Čas. zákl.:</span>
                <select
                  value={timebaseSamples}
                  onChange={(e) => setTimebaseSamples(Number(e.target.value))}
                  className="bg-[#07090E] border border-slate-700 rounded px-1.5 py-0.5 text-slate-200 text-xs"
                >
                  <option value={80}>20 ms/div</option>
                  <option value={180}>50 ms/div</option>
                  <option value={320}>100 ms/div</option>
                  <option value={560}>200 ms/div</option>
                </select>
              </label>
              <label className="flex items-center gap-1.5">
                <span>Trigger:</span>
                <select
                  value={triggerCh}
                  onChange={(e) => setTriggerCh(Number(e.target.value))}
                  className="bg-[#07090E] border border-slate-700 rounded px-1.5 py-0.5 text-slate-200 text-xs"
                >
                  <option value={0}>CH1</option>
                  <option value={1}>CH2</option>
                  <option value={2}>CH3</option>
                  <option value={3}>CH4</option>
                </select>
                <select
                  value={triggerEdge}
                  onChange={(e) => setTriggerEdge(e.target.value as 'rising' | 'falling' | 'free')}
                  className="bg-[#07090E] border border-slate-700 rounded px-1.5 py-0.5 text-slate-200 text-xs"
                >
                  <option value="rising">↗ Náběžná</option>
                  <option value="falling">↘ Sestupná</option>
                  <option value="free">Auto / Volný</option>
                </select>
              </label>
            </div>
          )}

          {expanded && activeTab === 'analyzer' && (
            <div className="hidden lg:flex items-center gap-3 ml-2 text-xs font-mono text-slate-400 tabular-nums">
              <label className="flex items-center gap-1.5">
                <span>Zoom:</span>
                <select
                  value={laZoomSamples}
                  onChange={(e) => setLaZoomSamples(Number(e.target.value))}
                  className="bg-[#07090E] border border-slate-700 rounded px-1.5 py-0.5 text-slate-200 text-xs"
                >
                  <option value={60}>4× detail</option>
                  <option value={140}>2× standard</option>
                  <option value={300}>1× přehled</option>
                  <option value={560}>0.5× dlouhý záznam</option>
                </select>
              </label>
              <span className="text-slate-500">Najeďte myší na graf pro dekódování HEX/BIN</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`hidden sm:inline text-[11px] font-mono whitespace-nowrap ${
              simMode === 'perfboard' ? 'text-emerald-300' : 'text-cyan-300'
            }`}
          >
            {simMode === 'perfboard' ? 'Měření: Deska (fyzické dráty)' : 'Měření: Schéma'}
          </span>
          {expanded && (
            <button
              onClick={() => {
                if (!scopeFrozen) {
                  frozenSamplesRef.current = [...samples];
                }
                setScopeFrozen((v) => !v);
              }}
              className={`flex items-center gap-1 px-2 py-0.5 rounded text-xs font-mono border transition-colors ${
                scopeFrozen
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                  : 'bg-[#07090E] border-slate-700 text-slate-300 hover:border-slate-500'
              }`}
            >
              {scopeFrozen ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
              <span>{scopeFrozen ? 'HOLD' : 'RUN'}</span>
            </button>
          )}
          <button
            onClick={onToggleExpand}
            className="p-1 text-slate-400 hover:text-slate-100 rounded hover:bg-slate-800"
            title={expanded ? 'Sbalit přístroje' : 'Rozbalit přístroje'}
          >
            {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Instrument Body */}
      {expanded && activeTab === 'scope' && (
        <div className="flex-1 flex min-h-0">
          {/* Oscilloscope Screen */}
          <div className="flex-1 relative min-w-0">
            <canvas ref={scopeCanvasRef} className="w-full h-full block" />
          </div>

          {/* Right Channel Controls */}
          <div className="w-[310px] border-l border-slate-800 bg-[#0D121F] p-2.5 overflow-y-auto space-y-1.5 shrink-0">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-400 pb-1 border-b border-slate-800/80">
              <span className="flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-cyan-400" />
                Sondy osciloskopu
              </span>
              <span className="font-mono text-[10px] text-slate-500">5V TTL</span>
            </div>
            {project.scopeProbes.map((probe) => (
              <div
                key={probe.channel}
                className="flex items-center gap-1.5 py-1 border-b border-slate-800/40 last:border-none"
              >
                <button
                  onClick={() => onUpdateScopeProbe(probe.channel, { enabled: !probe.enabled })}
                  className="w-9 text-center py-0.5 rounded text-[11px] font-mono font-semibold border transition-opacity shrink-0"
                  style={{
                    borderColor: probe.enabled ? probe.color : '#334155',
                    color: probe.enabled ? probe.color : '#64748B',
                    backgroundColor: probe.enabled ? `${probe.color}18` : 'transparent',
                  }}
                >
                  CH{probe.channel + 1}
                </button>
                <select
                  value={probe.target ?? ''}
                  onChange={(e) => {
                    const val = e.target.value || null;
                    const opt = allPinTargets.find((o) => o.value === val);
                    onUpdateScopeProbe(probe.channel, {
                      target: val,
                      label: opt?.label ?? `CH${probe.channel + 1}`,
                      enabled: Boolean(val),
                    });
                  }}
                  className="flex-1 min-w-0 bg-[#07090E] border border-slate-800 rounded px-1.5 py-0.5 text-[11px] font-mono text-slate-200 truncate"
                >
                  <option value="">— Nepřipojeno —</option>
                  {allPinTargets.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <span className="w-16 text-right text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                  {probe.enabled && probe.target
                    ? estimateFrequencyHz(displaySamples, probe.channel)
                    : '--'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {expanded && activeTab === 'analyzer' && (
        <div className="flex-1 flex min-h-0">
          {/* Logic Analyzer Canvas */}
          <div className="flex-1 relative min-w-0">
            <canvas
              ref={laCanvasRef}
              className="w-full h-full block cursor-crosshair"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setLaHoverX(e.clientX - rect.left);
              }}
              onMouseLeave={() => setLaHoverX(null)}
            />
          </div>

          {/* Right Channel Selector */}
          <div className="w-[270px] border-l border-slate-800 bg-[#0D121F] p-2 overflow-y-auto space-y-1 shrink-0">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-400 pb-1 border-b border-slate-800/80">
              <span className="flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
                Kanály D0–D15
              </span>
            </div>
            {project.analyzerChannels.map((ch) => (
              <div key={ch.channel} className="flex items-center gap-1.5 py-0.5">
                <span
                  className="w-7 text-[10.5px] font-mono font-semibold shrink-0"
                  style={{ color: ch.enabled ? ch.color : '#64748B' }}
                >
                  D{ch.channel}
                </span>
                <select
                  value={ch.target ?? ''}
                  onChange={(e) => {
                    const val = e.target.value || null;
                    const opt = allPinTargets.find((o) => o.value === val);
                    onUpdateAnalyzerChannel(ch.channel, {
                      target: val,
                      label: opt?.label ?? `D${ch.channel}`,
                      enabled: Boolean(val),
                    });
                  }}
                  className="flex-1 min-w-0 bg-[#07090E] border border-slate-800 rounded px-1.5 py-0.5 text-[11px] font-mono text-slate-200 truncate"
                >
                  <option value="">— Volný kanál —</option>
                  {allPinTargets.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                {ch.target && (
                  <button
                    onClick={() =>
                      onUpdateAnalyzerChannel(ch.channel, {
                        target: null,
                        enabled: false,
                        label: `D${ch.channel}`,
                      })
                    }
                    className="p-0.5 text-slate-500 hover:text-rose-400"
                    title="Odpojit kanál"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
