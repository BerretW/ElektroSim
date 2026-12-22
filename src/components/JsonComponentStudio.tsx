import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Plus,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { ComponentDefinition } from '../types/circuit';
import { expandBoardCopperTraces } from '../data/componentLibrary';
import { renderPerfboardComponent, renderPrimitive } from './WidgetVisuals';

interface JsonComponentStudioProps {
  allComponents: ComponentDefinition[];
  initialDefId: string | null;
  onSaveCustomComponent: (def: ComponentDefinition) => void;
  onDeleteCustomComponent: (defId: string) => void;
}

const NEW_MODULE_TEMPLATE: ComponentDefinition = {
  id: 'custom_my_module',
  name: 'Vlastní Čínský Modul / IC',
  shortName: 'MY-IC',
  category: 'custom',
  package: 'MOD-4P',
  designatorPrefix: 'MOD',
  description: 'Ukázková šablona vlastní JSON součástky s real-time chováním v JS a vizuálem pro schéma i desku 30×30.',
  builtIn: false,
  pins: [
    { id: 'IN0', number: 1, name: 'IN0', direction: 'in', schX: 0, schY: 1, side: 'left', holeX: 0, holeY: 0 },
    { id: 'IN1', number: 2, name: 'IN1', direction: 'in', schX: 0, schY: 2, side: 'left', holeX: 0, holeY: 1 },
    { id: 'OUT0', number: 3, name: 'OUT0', direction: 'out', schX: 5, schY: 1, side: 'right', holeX: 3, holeY: 0 },
    { id: 'OUT1', number: 4, name: 'OUT1', direction: 'out', schX: 5, schY: 2, side: 'right', holeX: 3, holeY: 1 },
  ],
  schematicVisual: {
    width: 5,
    height: 3,
    primitives: [
      { type: 'rect', x: 10, y: 4, w: 80, h: 52, fill: '#111827', stroke: '#06B6D4', strokeWidth: 1.5, rx: 4 },
      { type: 'text', x: 50, y: 26, text: 'MY-IC', size: 11, fill: '#F1F5F9', anchor: 'middle', weight: 'bold' },
      { type: 'text', x: 50, y: 42, text: 'JSON API', size: 8, fill: '#67E8F9', anchor: 'middle' },
    ],
  },
  perfboardVisual: {
    widthHoles: 3,
    heightHoles: 2,
    bodyStyle: 'module_pcb',
    bodyColor: '#1E3A8A',
    silkLabel: 'MY-IC',
    accentColor: '#38BDF8',
  },
  behavior: {
    kind: 'script',
    defaultConfig: {},
    script: `const a = inputs.IN0 === '1';
const b = inputs.IN1 === '1';
return {
  OUT0: (a && b) ? '1' : '0',
  OUT1: (a !== b) ? '1' : '0',
};`,
  },
};

const NEW_BOARD_TEMPLATE: ComponentDefinition = {
  id: 'custom_board_24x18',
  name: 'Vlastní prototypová deska 24×18',
  shortName: 'PCB-24×18',
  category: 'board',
  package: 'PCB-24×18',
  designatorPrefix: 'PCB',
  description:
    'Vlastní JSON prototypová deska s horní a spodní napájecí sběrnicí a libovolnými vodivými měděnými spoji.',
  builtIn: false,
  pins: [],
  schematicVisual: {
    width: 6,
    height: 4,
    accentColor: '#10B981',
    primitives: [
      { type: 'rect', x: 8, y: 6, w: 104, h: 68, fill: '#0F241D', stroke: '#10B981', strokeWidth: 1.5, rx: 4 },
      { type: 'text', x: 60, y: 34, text: 'PCB 24×18', size: 10, fill: '#86EFAC', anchor: 'middle', weight: 'bold' },
      { type: 'text', x: 60, y: 52, text: 'CUSTOM JSON', size: 8, fill: '#6EE7B7', anchor: 'middle' },
    ],
  },
  perfboardVisual: {
    widthHoles: 24,
    heightHoles: 18,
    bodyStyle: 'module_pcb',
    bodyColor: '#0F241D',
    silkLabel: 'PCB-24×18',
    accentColor: '#10B981',
  },
  behavior: { kind: 'passive' },
  boardSpec: {
    cols: 24,
    rows: 18,
    pitchMm: 2.54,
    pcbColor: '#0F241D',
    borderColor: '#1E5B45',
    padColor: '#CFA052',
    silkColor: '#86EFAC',
    holeColor: '#07090E',
    mountingHoles: true,
    trenchRows: [2, 15],
    copperPatterns: [
      { kind: 'horizontal_rail', y: 0, xStart: 0, xEnd: 23, railType: 'vcc', label: '+5V' },
      { kind: 'horizontal_rail', y: 1, xStart: 0, xEnd: 23, railType: 'gnd', label: 'GND' },
      { kind: 'horizontal_rail', y: 16, xStart: 0, xEnd: 23, railType: 'gnd', label: 'GND' },
      { kind: 'horizontal_rail', y: 17, xStart: 0, xEnd: 23, railType: 'vcc', label: '+5V' },
    ],
    copperTraces: [
      { id: 'bus_demo', holes: [{ x: 4, y: 6 }, { x: 5, y: 6 }, { x: 6, y: 6 }], railType: 'signal' },
    ],
  },
};

export const JsonComponentStudio: React.FC<JsonComponentStudioProps> = ({
  allComponents,
  initialDefId,
  onSaveCustomComponent,
  onDeleteCustomComponent,
}) => {
  const initialComp =
    allComponents.find((c) => c.id === initialDefId) ?? allComponents[0];

  const [selectedId, setSelectedId] = useState<string>(initialComp.id);
  const [jsonText, setJsonText] = useState<string>(JSON.stringify(initialComp, null, 2));
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectComp = (comp: ComponentDefinition) => {
    setSelectedId(comp.id);
    setJsonText(JSON.stringify(comp, null, 2));
    setStatusMsg(null);
  };

  const parsedResult = useMemo<{ def: ComponentDefinition | null; error: string | null }>(() => {
    try {
      const obj = JSON.parse(jsonText) as ComponentDefinition;
      if (!obj.id || !obj.name || !Array.isArray(obj.pins) || !obj.schematicVisual || !obj.perfboardVisual) {
        return {
          def: null,
          error: 'JSON musí obsahovat pole id, name, pins[], schematicVisual a perfboardVisual.',
        };
      }
      return { def: obj, error: null };
    } catch (err) {
      return {
        def: null,
        error: err instanceof Error ? err.message : 'Neplatný JSON',
      };
    }
  }, [jsonText]);

  const handleSave = () => {
    if (!parsedResult.def) {
      setStatusMsg({ kind: 'err', text: parsedResult.error ?? 'Chyba JSON' });
      return;
    }
    const toSave: ComponentDefinition = {
      ...parsedResult.def,
      builtIn: false,
    };
    onSaveCustomComponent(toSave);
    setSelectedId(toSave.id);
    setStatusMsg({ kind: 'ok', text: `Součástka "${toSave.name}" uložena do knihovny.` });
  };

  const handleCloneAsCustom = () => {
    if (!parsedResult.def) return;
    const isBoard = parsedResult.def.category === 'board' || Boolean(parsedResult.def.boardSpec);
    const cloned: ComponentDefinition = {
      ...parsedResult.def,
      id: `${parsedResult.def.id}_custom_${Math.floor(Math.random() * 900 + 100)}`,
      name: `${parsedResult.def.name} (Vlastní)`,
      category: isBoard ? 'board' : 'custom',
      builtIn: false,
    };
    setSelectedId(cloned.id);
    setJsonText(JSON.stringify(cloned, null, 2));
    setStatusMsg({ kind: 'ok', text: 'Klon připraven — upravte JSON a klikněte na Uložit.' });
  };

  const handleCreateNew = () => {
    const fresh: ComponentDefinition = {
      ...NEW_MODULE_TEMPLATE,
      id: `custom_mod_${Math.floor(Math.random() * 900 + 100)}`,
    };
    setSelectedId(fresh.id);
    setJsonText(JSON.stringify(fresh, null, 2));
    setStatusMsg({ kind: 'ok', text: 'Vytvořena šablona nové JSON součástky.' });
  };

  const handleCreateNewBoard = () => {
    const fresh: ComponentDefinition = {
      ...structuredClone(NEW_BOARD_TEMPLATE),
      id: `custom_board_${Math.floor(Math.random() * 900 + 100)}`,
    };
    setSelectedId(fresh.id);
    setJsonText(JSON.stringify(fresh, null, 2));
    setStatusMsg({ kind: 'ok', text: 'Vytvořena šablona nové JSON prototypové desky.' });
  };

  const handleExportFile = () => {
    if (!parsedResult.def) return;
    const blob = new Blob([JSON.stringify(parsedResult.def, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${parsedResult.def.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const txt = String(reader.result ?? '');
      setJsonText(txt);
      try {
        const parsed = JSON.parse(txt) as ComponentDefinition;
        if (parsed.id && parsed.name && Array.isArray(parsed.pins)) {
          onSaveCustomComponent({ ...parsed, builtIn: false });
          setSelectedId(parsed.id);
          setStatusMsg({ kind: 'ok', text: `Naimportována součástka ${parsed.name}` });
        }
      } catch {
        setStatusMsg({ kind: 'err', text: 'Importovaný soubor není platný JSON součástky.' });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const previewDef = parsedResult.def;

  return (
    <div className="flex-1 flex min-h-0 bg-[#07090E]">
      {/* Left Component Browser */}
      <div className="w-64 border-r border-slate-800 bg-[#0B0E17] flex flex-col shrink-0">
        <div className="p-2.5 border-b border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-200">JSON Definice ({allComponents.length})</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={handleCreateNew}
              className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium bg-cyan-600 hover:bg-cyan-500 text-white rounded"
            >
              <Plus className="w-3 h-3" />
              Součástka
            </button>
            <button
              onClick={handleCreateNewBoard}
              className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium bg-emerald-700 hover:bg-emerald-600 text-white rounded"
            >
              <Plus className="w-3 h-3" />
              Deska PCB
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-slate-800/50">
          {allComponents.map((comp) => (
            <button
              key={comp.id}
              onClick={() => selectComp(comp)}
              className={`w-full text-left px-3 py-2 transition-colors ${
                selectedId === comp.id
                  ? 'bg-cyan-500/15 text-cyan-200'
                  : 'text-slate-300 hover:bg-slate-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium truncate">{comp.shortName}</span>
                <span className="text-[10px] font-mono text-slate-500">{comp.package}</span>
              </div>
              <div className="text-[11px] text-slate-400 truncate mt-0.5">{comp.name}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Center Raw JSON Editor */}
      <div className="flex-1 flex flex-col min-w-0 border-r border-slate-800">
        <div className="h-11 px-4 border-b border-slate-800 bg-[#0F1421] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 text-xs font-mono text-slate-300 truncate">
            <span className="font-semibold text-cyan-300">
              {previewDef?.id ?? 'invalid'}.json
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-400">
              Kompletní API (piny + schéma SVG + 2,54mm pouzdro + JS chování)
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleImportFile}
              className="hidden"
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded"
            >
              <Upload className="w-3.5 h-3.5" />
              Import
            </button>
            <button
              onClick={handleExportFile}
              disabled={!previewDef}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 rounded"
            >
              <Download className="w-3.5 h-3.5" />
              Export
            </button>
            <button
              onClick={handleCloneAsCustom}
              disabled={!previewDef}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 rounded"
            >
              <Copy className="w-3.5 h-3.5" />
              Klonovat
            </button>
            {previewDef && !previewDef.builtIn && (
              <button
                onClick={() => {
                  onDeleteCustomComponent(previewDef.id);
                  selectComp(allComponents[0]);
                }}
                className="p-1.5 text-rose-400 hover:bg-rose-950/50 rounded"
                title="Smazat vlastní součástku"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              onClick={handleSave}
              disabled={!previewDef}
              className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white rounded"
            >
              <Save className="w-3.5 h-3.5" />
              Uložit do knihovny
            </button>
          </div>
        </div>

        <textarea
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
          spellCheck={false}
          className="flex-1 w-full bg-[#07090E] p-4 font-mono text-xs text-slate-200 leading-relaxed resize-none focus:outline-none"
        />

        {(parsedResult.error || statusMsg) && (
          <div
            className={`px-4 py-2 text-xs font-mono border-t flex items-center gap-2 ${
              parsedResult.error || statusMsg?.kind === 'err'
                ? 'bg-rose-950/30 border-rose-500/40 text-rose-300'
                : 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
            }`}
          >
            {!parsedResult.error && statusMsg?.kind === 'ok' && <Check className="w-3.5 h-3.5" />}
            <span>{parsedResult.error ?? statusMsg?.text}</span>
          </div>
        )}
      </div>

      {/* Right Live Preview (Board PCB Layout OR Dual Schematic + Footprint Preview) */}
      <div className="w-[340px] bg-[#0B0E17] p-4 overflow-y-auto space-y-5 shrink-0">
        {previewDef?.boardSpec ? (
          <>
            <div>
              <h3 className="text-xs font-semibold text-slate-200 mb-2">
                Živý náhled — Prototypová deska ({previewDef.boardSpec.cols}×{previewDef.boardSpec.rows})
              </h3>
              <div className="h-72 bg-[#07090E] border border-slate-800 rounded flex items-center justify-center overflow-hidden p-3">
                {(() => {
                  const spec = previewDef.boardSpec!;
                  const pCols = Math.max(4, Math.min(120, Math.round(spec.cols || 30)));
                  const pRows = Math.max(4, Math.min(90, Math.round(spec.rows || 30)));
                  const step = 12;
                  const m = 16;
                  const w = (pCols - 1) * step + m * 2;
                  const h = (pRows - 1) * step + m * 2;
                  const trenches = new Set(spec.trenchRows ?? []);
                  const traces = expandBoardCopperTraces(spec);
                  const bands: Array<{ yStart: number; yEnd: number }> = [];
                  let bStart: number | null = null;
                  for (let y = 0; y < pRows; y++) {
                    if (trenches.has(y)) {
                      if (bStart !== null) {
                        bands.push({ yStart: bStart, yEnd: y - 1 });
                        bStart = null;
                      }
                    } else if (bStart === null) {
                      bStart = y;
                    }
                  }
                  if (bStart !== null) bands.push({ yStart: bStart, yEnd: pRows - 1 });
                  return (
                    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-full">
                      <defs>
                        <pattern
                          id="studio-board-hole-pat"
                          x={m - step / 2}
                          y={m - step / 2}
                          width={step}
                          height={step}
                          patternUnits="userSpaceOnUse"
                        >
                          <circle cx={step / 2} cy={step / 2} r={2.8} fill={spec.padColor} />
                          <circle cx={step / 2} cy={step / 2} r={1.3} fill={spec.holeColor ?? '#07090E'} />
                        </pattern>
                      </defs>
                      <rect
                        x={1}
                        y={1}
                        width={w - 2}
                        height={h - 2}
                        rx={6}
                        fill={spec.pcbColor}
                        stroke={spec.borderColor}
                        strokeWidth={2}
                      />
                      {Array.from(trenches).map((ry) => (
                        <rect
                          key={`pt-${ry}`}
                          x={m - 4}
                          y={m + ry * step - 3.5}
                          width={(pCols - 1) * step + 8}
                          height={7}
                          rx={2}
                          fill="#07090E"
                          opacity={0.5}
                        />
                      ))}
                      {traces.map((tr) => (
                        <polyline
                          key={tr.id}
                          points={tr.holes.map((pt) => `${m + pt.x * step},${m + pt.y * step}`).join(' ')}
                          fill="none"
                          stroke={
                            tr.railType === 'vcc'
                              ? '#EF4444'
                              : tr.railType === 'gnd'
                                ? '#3B82F6'
                                : spec.padColor
                          }
                          strokeWidth={5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          opacity={0.55}
                        />
                      ))}
                      {bands.map((b, i) => (
                        <rect
                          key={`pb-${i}`}
                          x={m - step / 2}
                          y={m + b.yStart * step - step / 2}
                          width={pCols * step}
                          height={(b.yEnd - b.yStart + 1) * step}
                          fill="url(#studio-board-hole-pat)"
                        />
                      ))}
                    </svg>
                  );
                })()}
              </div>
              <div className="mt-2 text-[11px] font-mono text-slate-400 flex items-center justify-between">
                <span>
                  Rozměr: {((previewDef.boardSpec.cols - 1) * (previewDef.boardSpec.pitchMm || 2.54)).toFixed(1)} ×{' '}
                  {((previewDef.boardSpec.rows - 1) * (previewDef.boardSpec.pitchMm || 2.54)).toFixed(1)} mm
                </span>
                <span>{expandBoardCopperTraces(previewDef.boardSpec).length} měděných spojů</span>
              </div>
            </div>

            <div className="text-[11px] text-slate-400 space-y-1.5 border-t border-slate-800 pt-3 leading-relaxed">
              <div className="font-semibold text-slate-200">JSON API pro desky (boardSpec)</div>
              <p>
                Deska spojů je plnohodnotná součástka s <code className="text-emerald-300">category: "board"</code> a objektem{' '}
                <code className="text-emerald-300">boardSpec</code>.
              </p>
              <p>
                Vodivé měděné cesty a napájecí lišty lze definovat přes <code className="text-cyan-300">copperPatterns</code>{' '}
                (<code className="text-slate-300">horizontal_rail</code>, <code className="text-slate-300">vertical_rail</code>,{' '}
                <code className="text-slate-300">horizontal_strips</code>, <code className="text-slate-300">vertical_strips</code>) nebo
                přesně bod po bodu v <code className="text-cyan-300">copperTraces</code>.
              </p>
            </div>
          </>
        ) : (
          <>
            <div>
              <h3 className="text-xs font-semibold text-slate-200 mb-2">
                Živý náhled — Symbol schématu
              </h3>
              <div className="h-56 bg-[#07090E] border border-slate-800 rounded flex items-center justify-center overflow-hidden p-3">
                {previewDef ? (
                  <svg
                    viewBox={`-25 -25 ${previewDef.schematicVisual.width * 20 + 50} ${
                      previewDef.schematicVisual.height * 20 + 50
                    }`}
                    className="w-full h-full"
                  >
                    {previewDef.schematicVisual.primitives.map((p, i) => renderPrimitive(p, i))}
                    {previewDef.pins.map((pin) => (
                      <g key={pin.id}>
                        <circle cx={pin.schX * 20} cy={pin.schY * 20} r={3.5} fill="#06B6D4" />
                        <text
                          x={pin.schX * 20 + (pin.side === 'left' ? 12 : -12)}
                          y={pin.schY * 20 + 3}
                          fontSize={8.5}
                          fill="#CBD5E1"
                          textAnchor={pin.side === 'left' ? 'start' : 'end'}
                          fontFamily="IBM Plex Mono, monospace"
                        >
                          {pin.name}
                        </text>
                      </g>
                    ))}
                  </svg>
                ) : (
                  <span className="text-xs text-slate-500">Opravte JSON pro náhled</span>
                )}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-200 mb-2">
                Živý náhled — Pouzdro na desce (2,54 mm)
              </h3>
              <div className="h-56 bg-[#0C241A] border border-slate-800 rounded flex items-center justify-center overflow-hidden p-3">
                {previewDef ? (
                  <svg
                    viewBox={`-36 -36 ${Math.max(4, previewDef.perfboardVisual.widthHoles) * 24 + 72} ${
                      Math.max(4, previewDef.perfboardVisual.heightHoles) * 24 + 72
                    }`}
                    className="w-full h-full"
                  >
                    {/* Background 2.54mm holes */}
                    {Array.from(
                      { length: Math.max(5, previewDef.perfboardVisual.heightHoles + 2) },
                      (_, y) =>
                        Array.from(
                          { length: Math.max(5, previewDef.perfboardVisual.widthHoles + 2) },
                          (_, x) => (
                            <g key={`${x}-${y}`}>
                              <circle cx={(x - 1) * 24} cy={(y - 1) * 24} r={5.5} fill="#CFA052" />
                              <circle cx={(x - 1) * 24} cy={(y - 1) * 24} r={3} fill="#07090E" />
                            </g>
                          ),
                        ),
                    )}
                    {renderPerfboardComponent(
                      previewDef,
                      {
                        instanceId: 'preview',
                        defId: previewDef.id,
                        designator: `${previewDef.designatorPrefix}1`,
                        schX: 0,
                        schY: 0,
                        schRotation: 0,
                        boardX: 0,
                        boardY: 0,
                        boardRotation: 0,
                        config: previewDef.behavior.defaultConfig ?? {},
                      },
                      {},
                      24,
                      () => {},
                    )}
                  </svg>
                ) : (
                  <span className="text-xs text-slate-500">Opravte JSON pro náhled</span>
                )}
              </div>
            </div>

            <div className="text-[11px] text-slate-400 space-y-1.5 border-t border-slate-800 pt-3 leading-relaxed">
              <div className="font-semibold text-slate-200">Nápověda k JSON Behavior API</div>
              <p>
                Skript běží v reálném čase s argumenty <code className="text-cyan-300">(inputs, state, config, ctx)</code> a vrací objekt{' '}
                <code className="text-cyan-300">{`{ PIN_ID: '0' | '1' | 'Z' }`}</code>.
              </p>
              <p>
                K dispozici je <code className="text-emerald-300">ctx.simTimeMs</code>,{' '}
                <code className="text-emerald-300">ctx.tick</code> a Web Audio rozhraní{' '}
                <code className="text-emerald-300">ctx.audio.updateSn76489 / updateSaa1099 / setBuzzer</code>.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
