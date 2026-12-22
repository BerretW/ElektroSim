import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Code2, Copy, Layers, RotateCw, Trash2 } from 'lucide-react';
import {
  CircuitProject,
  ComponentDefinition,
  ComponentInstance,
  PERFBOARD_WIRE_COLORS,
  PerfboardWire,
  Point2D,
  SimulationSnapshot,
  WireColorName,
} from '../types/circuit';
import { expandBoardCopperTraces, getActiveBoardDef } from '../data/componentLibrary';
import { ComputedNetlist, getPerfboardPinHolePos } from '../engine/netlist';
import { renderPerfboardComponent } from './WidgetVisuals';
import { ContextMenu, ContextMenuState } from './ContextMenu';

export type PerfboardTool = 'select' | 'wire';

interface PerfboardCanvasProps {
  project: CircuitProject;
  compMap: Map<string, ComponentDefinition>;
  netlist: ComputedNetlist;
  snapshot: SimulationSnapshot | null;
  tool: PerfboardTool;
  wireColor: WireColorName;
  wireLayer: 'top' | 'bottom';
  showRatsnest: boolean;
  selectedId: string | null;
  selectedType: 'component' | 'boardWire' | null;
  onSelect: (type: 'component' | 'boardWire' | null, id: string | null) => void;
  onMoveComponent: (instanceId: string, boardX: number, boardY: number) => void;
  onDropNewComponent: (defId: string, boardX: number, boardY: number) => void;
  onAddBoardWire: (points: Point2D[], color: WireColorName, layer: 'top' | 'bottom') => void;
  onUpdateComponentConfig: (instanceId: string, patch: Record<string, unknown>) => void;
  onRotateComponent: (instanceId: string) => void;
  onDuplicateComponent: (instanceId: string) => void;
  onDeleteComponent: (instanceId: string) => void;
  onDeleteBoardWire: (wireId: string) => void;
  onUpdateBoardWire: (wireId: string, patch: Partial<Pick<PerfboardWire, 'color' | 'layer'>>) => void;
  onOpenInJsonStudio: (defId: string) => void;
}

const PITCH = 24; // 24px per 2.54mm hole
const MARGIN = 44;

function rowLabel(idx: number): string {
  let n = idx;
  let out = '';
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

export const PerfboardCanvas: React.FC<PerfboardCanvasProps> = ({
  project,
  compMap,
  netlist,
  snapshot,
  tool,
  wireColor,
  wireLayer,
  showRatsnest,
  selectedId,
  selectedType,
  onSelect,
  onMoveComponent,
  onDropNewComponent,
  onAddBoardWire,
  onUpdateComponentConfig,
  onRotateComponent,
  onDuplicateComponent,
  onDeleteComponent,
  onDeleteBoardWire,
  onUpdateBoardWire,
  onOpenInJsonStudio,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [pan, setPan] = useState<Point2D>({ x: 32, y: 12 });
  const [zoom, setZoom] = useState<number>(0.86);
  const [hoverHole, setHoverHole] = useState<Point2D | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const [panning, setPanning] = useState<{ startClient: Point2D; origPan: Point2D } | null>(null);
  const [dragComp, setDragComp] = useState<{
    id: string;
    startHole: Point2D;
    origX: number;
    origY: number;
  } | null>(null);

  const [wirePoints, setWirePoints] = useState<Point2D[]>([]);

  const boardDef = useMemo(() => getActiveBoardDef(project, compMap), [project, compMap]);
  const boardSpec = boardDef.boardSpec ?? {
    cols: 30,
    rows: 30,
    pitchMm: 2.54,
    pcbColor: '#0C241A',
    borderColor: '#1F4B38',
    padColor: '#CFA052',
    silkColor: '#86EFAC',
    holeColor: '#07090E',
    mountingHoles: true,
    trenchRows: [],
    copperPatterns: [],
    copperTraces: [],
  };
  const cols = Math.max(4, Math.min(120, Math.round(boardSpec.cols || 30)));
  const rows = Math.max(4, Math.min(90, Math.round(boardSpec.rows || 30)));
  const pitchMm = boardSpec.pitchMm || 2.54;
  const boardW = (cols - 1) * PITCH + MARGIN * 2;
  const boardH = (rows - 1) * PITCH + MARGIN * 2;
  const trenchSet = useMemo(() => new Set(boardSpec.trenchRows ?? []), [boardSpec]);
  const copperTraces = useMemo(() => expandBoardCopperTraces(boardSpec), [boardSpec]);

  // Compute contiguous non-trench row bands so the static hole grid renders via a single crisp SVG <pattern>
  const holeBands = useMemo(() => {
    const bands: Array<{ yStart: number; yEnd: number }> = [];
    let curStart: number | null = null;
    for (let y = 0; y < rows; y++) {
      if (trenchSet.has(y)) {
        if (curStart !== null) {
          bands.push({ yStart: curStart, yEnd: y - 1 });
          curStart = null;
        }
      } else if (curStart === null) {
        curStart = y;
      }
    }
    if (curStart !== null) {
      bands.push({ yStart: curStart, yEnd: rows - 1 });
    }
    return bands;
  }, [rows, trenchSet]);

  const fitBoardToViewport = useCallback(() => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width < 40 || rect.height < 40) {
      const fallbackZoom = Math.min(0.86, Math.max(0.28, 720 / Math.max(boardW, boardH)));
      setZoom(fallbackZoom);
      setPan({ x: 24, y: 14 });
      return;
    }
    const padX = 36;
    const padY = 48;
    const scaleX = (rect.width - padX * 2) / boardW;
    const scaleY = (rect.height - padY * 2) / boardH;
    const nextZoom = Math.max(0.2, Math.min(1.05, Math.min(scaleX, scaleY)));
    const nextPanX = Math.round((rect.width - boardW * nextZoom) / 2);
    const nextPanY = Math.round((rect.height - boardH * nextZoom) / 2) - 8;
    setZoom(nextZoom);
    setPan({ x: Math.max(12, nextPanX), y: Math.max(8, nextPanY) });
  }, [boardW, boardH]);

  useEffect(() => {
    fitBoardToViewport();
  }, [boardDef.id, cols, rows, fitBoardToViewport]);

  const clientToHole = (clientX: number, clientY: number): Point2D => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const wx = (clientX - rect.left - pan.x) / zoom;
    const wy = (clientY - rect.top - pan.y) / zoom;
    const hx = Math.round((wx - MARGIN) / PITCH);
    const hy = Math.round((wy - MARGIN) / PITCH);
    return {
      x: Math.max(0, Math.min(cols - 1, hx)),
      y: Math.max(0, Math.min(rows - 1, hy)),
    };
  };

  const holePx = (h: number) => MARGIN + h * PITCH;

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    const nextZoom = Math.min(2.4, Math.max(0.2, zoom * factor));
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    setPan({
      x: mx - ((mx - pan.x) / zoom) * nextZoom,
      y: my - ((my - pan.y) / zoom) * nextZoom,
    });
    setZoom(nextZoom);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const h = clientToHole(e.clientX, e.clientY);
    setHoverHole(h);

    if (panning) {
      setPan({
        x: panning.origPan.x + (e.clientX - panning.startClient.x),
        y: panning.origPan.y + (e.clientY - panning.startClient.y),
      });
      return;
    }

    if (dragComp) {
      const dx = h.x - dragComp.startHole.x;
      const dy = h.y - dragComp.startHole.y;
      const inst = project.components.find((c) => c.instanceId === dragComp.id);
      const def = inst ? compMap.get(inst.defId) : undefined;
      const effW = def
        ? inst?.boardRotation === 90 || inst?.boardRotation === 270
          ? def.perfboardVisual.heightHoles
          : def.perfboardVisual.widthHoles
        : 0;
      const effH = def
        ? inst?.boardRotation === 90 || inst?.boardRotation === 270
          ? def.perfboardVisual.widthHoles
          : def.perfboardVisual.heightHoles
        : 0;
      const nx = Math.max(0, Math.min(Math.max(0, cols - 1 - effW), dragComp.origX + dx));
      const ny = Math.max(0, Math.min(Math.max(0, rows - 1 - effH), dragComp.origY + dy));
      onMoveComponent(dragComp.id, nx, ny);
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      setPanning({ startClient: { x: e.clientX, y: e.clientY }, origPan: pan });
      return;
    }

    if (e.button === 2) {
      e.preventDefault();
      if (wirePoints.length > 0) setWirePoints([]);
      return;
    }

    setContextMenu(null);
    const h = clientToHole(e.clientX, e.clientY);

    if (tool === 'wire') {
      if (wirePoints.length === 0) {
        setWirePoints([h]);
      } else {
        const last = wirePoints[wirePoints.length - 1];
        if (last.x === h.x && last.y === h.y) {
          if (wirePoints.length >= 2) {
            onAddBoardWire(wirePoints, wireColor, wireLayer);
          }
          setWirePoints([]);
          return;
        }
        const combined = [...wirePoints, h];
        // Finish wire automatically if user clicked a component pin hole
        const hitPin = project.components.some((inst) => {
          const def = compMap.get(inst.defId);
          if (!def) return false;
          return def.pins.some((p) => {
            const hp = getPerfboardPinHolePos(inst, def, p);
            return hp.x === h.x && hp.y === h.y;
          });
        });

        if (hitPin) {
          onAddBoardWire(combined, wireColor, wireLayer);
          setWirePoints([]);
        } else {
          setWirePoints(combined);
        }
      }
      return;
    }

    if (tool === 'select') {
      onSelect(null, null);
    }
  };

  const handleMouseUp = () => {
    setDragComp(null);
    setPanning(null);
  };

  const handleDoubleClick = () => {
    if (tool === 'wire' && wirePoints.length >= 2) {
      onAddBoardWire(wirePoints, wireColor, wireLayer);
      setWirePoints([]);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const defId = e.dataTransfer.getData('application/x-logilab-component');
    if (!defId) return;
    const h = clientToHole(e.clientX, e.clientY);
    onDropNewComponent(defId, h.x, h.y);
  };

  const getBodyTransform = (inst: ComponentInstance, def: ComponentDefinition): string => {
    const wPx = def.perfboardVisual.widthHoles * PITCH;
    const hPx = def.perfboardVisual.heightHoles * PITCH;
    const tx = holePx(inst.boardX);
    const ty = holePx(inst.boardY);
    switch (inst.boardRotation) {
      case 90:
        return `translate(${tx + hPx}, ${ty}) rotate(90)`;
      case 180:
        return `translate(${tx + wPx}, ${ty + hPx}) rotate(180)`;
      case 270:
        return `translate(${tx}, ${ty + wPx}) rotate(270)`;
      default:
        return `translate(${tx}, ${ty})`;
    }
  };

  // Pre-compute map of active HIGH holes for live copper pad illumination (pins + active wire endpoints)
  const holeHighSet = new Set<string>();
  if (snapshot) {
    for (const inst of project.components) {
      const def = compMap.get(inst.defId);
      if (!def) continue;
      for (const pin of def.pins) {
        if (snapshot.pinLevels[`${inst.instanceId}:${pin.id}`] === '1') {
          const hp = getPerfboardPinHolePos(inst, def, pin);
          holeHighSet.add(`${hp.x},${hp.y}`);
        }
      }
    }
    for (const bw of project.perfboardWires) {
      const netId = netlist.boardWireToNetId[bw.id];
      if (!netId || snapshot.netLevels[netId] !== '1' || bw.points.length < 2) continue;
      if (bw.layer === 'top') {
        const s = bw.points[0];
        const e = bw.points[bw.points.length - 1];
        holeHighSet.add(`${s.x},${s.y}`);
        holeHighSet.add(`${e.x},${e.y}`);
      } else {
        for (const pt of bw.points) {
          holeHighSet.add(`${pt.x},${pt.y}`);
        }
      }
    }
    for (const tr of copperTraces) {
      if (!tr.id) continue;
      const netId = netlist.boardTraceToNetId[tr.id];
      if (!netId || snapshot.netLevels[netId] !== '1') continue;
      for (const h of tr.holes) {
        holeHighSet.add(`${h.x},${h.y}`);
      }
    }
  }

  const colorMap = new Map(PERFBOARD_WIRE_COLORS.map((c) => [c.id, c]));
  const activeColorSpec = colorMap.get(wireColor) ?? PERFBOARD_WIRE_COLORS[0];

  const routedPct =
    netlist.routedStats.totalPairs === 0
      ? 100
      : Math.round((netlist.routedStats.routedPairs / netlist.routedStats.totalPairs) * 100);

  const openComponentContextMenu = (
    e: React.MouseEvent,
    inst: ComponentInstance,
    def: ComponentDefinition,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (wirePoints.length > 0) return;
    onSelect('component', inst.instanceId);
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      title: `${inst.designator} · ${def.shortName}`,
      subtitle: `${def.name} (${def.package})`,
      items: [
        {
          kind: 'action',
          id: 'rotate',
          label: 'Otočit o 90° na desce',
          icon: <RotateCw className="w-3.5 h-3.5" />,
          shortcut: 'R',
          onClick: () => onRotateComponent(inst.instanceId),
        },
        {
          kind: 'action',
          id: 'duplicate',
          label: 'Duplikovat součástku',
          icon: <Copy className="w-3.5 h-3.5" />,
          onClick: () => onDuplicateComponent(inst.instanceId),
        },
        {
          kind: 'action',
          id: 'json',
          label: 'Upravit JSON součástky',
          icon: <Code2 className="w-3.5 h-3.5" />,
          onClick: () => onOpenInJsonStudio(def.id),
        },
        { kind: 'divider', id: 'div-pb-c' },
        {
          kind: 'action',
          id: 'delete',
          label: 'Smazat součástku',
          icon: <Trash2 className="w-3.5 h-3.5" />,
          shortcut: 'Del',
          danger: true,
          onClick: () => onDeleteComponent(inst.instanceId),
        },
      ],
    });
  };

  const openWireContextMenu = (e: React.MouseEvent, bw: PerfboardWire) => {
    e.preventDefault();
    e.stopPropagation();
    if (wirePoints.length > 0) return;
    onSelect('boardWire', bw.id);
    const nextLayer = bw.layer === 'top' ? 'bottom' : 'top';
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      title: bw.layer === 'top' ? 'Drát (Horní izolovaný)' : 'Spoj (Spodní pocínovaný)',
      subtitle: `${bw.points.length} bodů`,
      items: [
        {
          kind: 'action',
          id: 'flip-layer',
          label:
            nextLayer === 'bottom'
              ? 'Přepnout na spodní spoj'
              : 'Přepnout na horní drát',
          icon: <Layers className="w-3.5 h-3.5" />,
          onClick: () => onUpdateBoardWire(bw.id, { layer: nextLayer }),
        },
        { kind: 'divider', id: 'div-pb-w1' },
        {
          kind: 'color-picker',
          id: 'wire-color',
          label: 'Barva drátu',
          activeColor: bw.color,
          onSelectColor: (color) => onUpdateBoardWire(bw.id, { color }),
        },
        { kind: 'divider', id: 'div-pb-w2' },
        {
          kind: 'action',
          id: 'delete-wire',
          label: 'Smazat drát',
          icon: <Trash2 className="w-3.5 h-3.5" />,
          shortcut: 'Del',
          danger: true,
          onClick: () => onDeleteBoardWire(bw.id),
        },
      ],
    });
  };

  return (
    <div className="relative flex-1 h-full overflow-hidden bg-[#07090E] select-none">
      <svg
        ref={svgRef}
        className={`w-full h-full ${
          panning
            ? 'cursor-grabbing'
            : tool === 'wire'
              ? 'cursor-crosshair'
              : 'cursor-default'
        }`}
        onWheel={handleWheel}
        onMouseMove={handleMouseMove}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onDoubleClick={handleDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
      >
        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* JSON-defined Prototype Board Substrate */}
          <rect
            x={0}
            y={0}
            width={boardW}
            height={boardH}
            rx={10}
            fill={boardSpec.pcbColor}
            stroke={boardSpec.borderColor}
            strokeWidth={3}
          />
          <rect
            x={8}
            y={8}
            width={boardW - 16}
            height={boardH - 16}
            rx={6}
            fill="none"
            stroke={boardSpec.borderColor}
            strokeWidth={1}
            opacity={0.7}
          />

          {/* Optional 4 Corner Mounting Holes */}
          {boardSpec.mountingHoles !== false &&
            [
              [18, 18],
              [boardW - 18, 18],
              [18, boardH - 18],
              [boardW - 18, boardH - 18],
            ].map(([cx, cy], idx) => (
              <g key={`mnt-${idx}`}>
                <circle cx={cx} cy={cy} r={8} fill={boardSpec.padColor} stroke="#7A5A28" strokeWidth={1.2} />
                <circle cx={cx} cy={cy} r={4.8} fill={boardSpec.holeColor ?? '#07090E'} />
              </g>
            ))}

          {/* Silkscreen Coordinate Rulers (1..cols top/bottom, A.. left/right) */}
          {Array.from({ length: cols }, (_, i) => (
            <g key={`clbl-${i}`} className="pointer-events-none">
              <text
                x={holePx(i)}
                y={22}
                fontSize={8.5}
                fill={boardSpec.silkColor}
                opacity={0.78}
                textAnchor="middle"
                fontFamily="IBM Plex Mono, monospace"
              >
                {i + 1}
              </text>
              <text
                x={holePx(i)}
                y={boardH - 14}
                fontSize={8.5}
                fill={boardSpec.silkColor}
                opacity={0.55}
                textAnchor="middle"
                fontFamily="IBM Plex Mono, monospace"
              >
                {i + 1}
              </text>
            </g>
          ))}
          {Array.from({ length: rows }, (_, i) => (
            <g key={`rlbl-${i}`} className="pointer-events-none">
              <text
                x={22}
                y={holePx(i) + 3}
                fontSize={8.5}
                fill={boardSpec.silkColor}
                opacity={trenchSet.has(i) ? 0.25 : 0.78}
                textAnchor="middle"
                fontFamily="IBM Plex Mono, monospace"
              >
                {rowLabel(i)}
              </text>
              <text
                x={boardW - 20}
                y={holePx(i) + 3}
                fontSize={8.5}
                fill={boardSpec.silkColor}
                opacity={trenchSet.has(i) ? 0.25 : 0.55}
                textAnchor="middle"
                fontFamily="IBM Plex Mono, monospace"
              >
                {rowLabel(i)}
              </text>
            </g>
          ))}

          {/* Non-drilled Trench Rows (e.g., Breadboard DIP center trench / bus divider) */}
          {Array.from(trenchSet).map((ry) => (
            <rect
              key={`trench-${ry}`}
              x={MARGIN - 10}
              y={holePx(ry) - 7}
              width={(cols - 1) * PITCH + 20}
              height={14}
              rx={3}
              fill="#07090E"
              opacity={0.45}
              className="pointer-events-none"
            />
          ))}

          {/* Built-in JSON Board Conductive Copper Traces / Strips / Power Rails */}
          {copperTraces.map((tr) => {
            if (tr.holes.length < 2) return null;
            const netId = tr.id ? netlist.boardTraceToNetId[tr.id] : undefined;
            const isHigh = Boolean(netId && snapshot?.netLevels[netId] === '1');
            const pts = tr.holes.map((h) => `${holePx(h.x)},${holePx(h.y)}`).join(' ');
            const strokeColor = isHigh
              ? '#10B981'
              : tr.railType === 'vcc'
                ? '#B91C1C'
                : tr.railType === 'gnd'
                  ? '#1D4ED8'
                  : boardSpec.padColor;
            const firstH = tr.holes[0];
            return (
              <g key={tr.id} className="pointer-events-none">
                <polyline
                  points={pts}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={tr.railType === 'vcc' || tr.railType === 'gnd' ? 10 : 9}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={isHigh ? 0.65 : tr.railType && tr.railType !== 'signal' ? 0.42 : 0.34}
                />
                {tr.label && (
                  <text
                    x={holePx(firstH.x) - 16}
                    y={holePx(firstH.y) + 3}
                    fontSize={8}
                    fontWeight="bold"
                    fill={tr.railType === 'vcc' ? '#FCA5A5' : tr.railType === 'gnd' ? '#93C5FD' : boardSpec.silkColor}
                    textAnchor="end"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {tr.label}
                  </text>
                )}
              </g>
            );
          })}

          {/* Fast SVG Pattern for Plated Through-Holes Grid (60 FPS even on 100x65 boards!) */}
          <defs>
            <pattern
              id="perf-hole-pattern"
              x={MARGIN - PITCH / 2}
              y={MARGIN - PITCH / 2}
              width={PITCH}
              height={PITCH}
              patternUnits="userSpaceOnUse"
            >
              <circle cx={PITCH / 2} cy={PITCH / 2} r={6} fill={boardSpec.padColor} opacity={0.92} />
              <circle cx={PITCH / 2} cy={PITCH / 2} r={3.2} fill={boardSpec.holeColor ?? '#07090E'} />
            </pattern>
          </defs>

          {holeBands.map((band, idx) => (
            <rect
              key={`hband-${idx}`}
              x={MARGIN - PITCH / 2}
              y={MARGIN + band.yStart * PITCH - PITCH / 2}
              width={cols * PITCH}
              height={(band.yEnd - band.yStart + 1) * PITCH}
              fill="url(#perf-hole-pattern)"
              className="pointer-events-none"
            />
          ))}

          {/* Active HIGH Hole Highlights */}
          {Array.from(holeHighSet).map((key) => {
            const [hxStr, hyStr] = key.split(',');
            const hx = Number(hxStr);
            const hy = Number(hyStr);
            if (hx < 0 || hx >= cols || hy < 0 || hy >= rows || trenchSet.has(hy)) return null;
            return (
              <g key={`hh-${key}`} className="pointer-events-none">
                <circle cx={holePx(hx)} cy={holePx(hy)} r={6.3} fill="#10B981" opacity={0.96} />
                <circle cx={holePx(hx)} cy={holePx(hy)} r={3.2} fill={boardSpec.holeColor ?? '#07090E'} />
              </g>
            );
          })}

          {/* Hovered Hole Reticle */}
          {hoverHole && !trenchSet.has(hoverHole.y) && (
            <g className="pointer-events-none">
              <circle
                cx={holePx(hoverHole.x)}
                cy={holePx(hoverHole.y)}
                r={7.4}
                fill="#22D3EE"
                opacity={0.95}
              />
              <circle
                cx={holePx(hoverHole.x)}
                cy={holePx(hoverHole.y)}
                r={3.2}
                fill={boardSpec.holeColor ?? '#07090E'}
              />
            </g>
          )}

          {/* Bottom-Layer Solder/Bridge Wires (rendered beneath components) */}
          {project.perfboardWires
            .filter((w) => w.layer === 'bottom')
            .map((bw) => {
              const spec = colorMap.get(bw.color) ?? PERFBOARD_WIRE_COLORS[0];
              const isSelected = selectedType === 'boardWire' && selectedId === bw.id;
              const netId = netlist.boardWireToNetId[bw.id];
              const isHigh = Boolean(netId && snapshot?.netLevels[netId] === '1');
              const pts = bw.points.map((p) => `${holePx(p.x)},${holePx(p.y)}`).join(' ');
              return (
                <g
                  key={bw.id}
                  onMouseDown={(e) => {
                    if (e.button === 0 && tool === 'select') {
                      e.stopPropagation();
                      setContextMenu(null);
                      onSelect('boardWire', bw.id);
                    }
                  }}
                  onContextMenu={(e) => openWireContextMenu(e, bw)}
                  className={tool === 'select' ? 'cursor-pointer' : ''}
                >
                  <polyline points={pts} fill="none" stroke="transparent" strokeWidth={12} />
                  <polyline
                    points={pts}
                    fill="none"
                    stroke={isSelected ? '#22D3EE' : spec.hex}
                    strokeWidth={4}
                    strokeDasharray="6 4"
                    opacity={0.78}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {isHigh && (
                    <polyline
                      points={pts}
                      fill="none"
                      stroke="#34D399"
                      strokeWidth={1.3}
                      opacity={0.85}
                      strokeDasharray="4 4"
                      strokeLinecap="round"
                    />
                  )}
                </g>
              );
            })}

          {/* Placed Components on 30x30 Perfboard */}
          {project.components.map((inst) => {
            const def = compMap.get(inst.defId);
            if (!def) return null;
            const isSelected = selectedType === 'component' && selectedId === inst.instanceId;
            const instState = snapshot?.instanceStates[inst.instanceId] ?? {};
            const wPx = def.perfboardVisual.widthHoles * PITCH;
            const hPx = def.perfboardVisual.heightHoles * PITCH;

            return (
              <g key={inst.instanceId}>
                <g
                  transform={getBodyTransform(inst, def)}
                  onMouseDown={(e) => {
                    if (e.button !== 0 || e.altKey) return;
                    if (tool === 'select') {
                      e.stopPropagation();
                      setContextMenu(null);
                      onSelect('component', inst.instanceId);
                      setDragComp({
                        id: inst.instanceId,
                        startHole: clientToHole(e.clientX, e.clientY),
                        origX: inst.boardX,
                        origY: inst.boardY,
                      });
                    }
                  }}
                  onContextMenu={(e) => openComponentContextMenu(e, inst, def)}
                  className={tool === 'select' ? 'cursor-move' : 'pointer-events-none'}
                >
                  {/* Transparent hit target so even 1-hole components are effortless to grab */}
                  {tool === 'select' && (
                    <rect
                      x={-11}
                      y={-11}
                      width={wPx + 22}
                      height={hPx + 22}
                      rx={5}
                      fill="transparent"
                    />
                  )}
                  {isSelected && (
                    <rect
                      x={-12}
                      y={-12}
                      width={wPx + 24}
                      height={hPx + 24}
                      rx={6}
                      fill="none"
                      stroke="#22D3EE"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                      className="pointer-events-none"
                    />
                  )}
                  {renderPerfboardComponent(def, inst, instState, PITCH, onUpdateComponentConfig)}
                </g>

                {/* Pin tooltip markers when selected */}
                {isSelected &&
                  def.pins.map((pin) => {
                    const hp = getPerfboardPinHolePos(inst, def, pin);
                    return (
                      <g key={`pb-p-${pin.id}`} className="pointer-events-none">
                        <circle
                          cx={holePx(hp.x)}
                          cy={holePx(hp.y)}
                          r={4.2}
                          fill="#06B6D4"
                          opacity={0.85}
                        />
                        <text
                          x={holePx(hp.x)}
                          y={holePx(hp.y) - 8}
                          fontSize={7.5}
                          fill="#67E8F9"
                          textAnchor="middle"
                          fontFamily="IBM Plex Mono, monospace"
                          fontWeight="bold"
                        >
                          {pin.name}
                        </text>
                      </g>
                    );
                  })}
              </g>
            );
          })}

          {/* Top-Layer Insulated Colored Jumper Wires */}
          {project.perfboardWires
            .filter((w) => w.layer === 'top')
            .map((bw) => {
              const spec = colorMap.get(bw.color) ?? PERFBOARD_WIRE_COLORS[0];
              const isSelected = selectedType === 'boardWire' && selectedId === bw.id;
              const netId = netlist.boardWireToNetId[bw.id];
              const isHigh = netId && snapshot?.netLevels[netId] === '1';
              const pts = bw.points.map((p) => `${holePx(p.x)},${holePx(p.y)}`).join(' ');
              const startPt = bw.points[0];
              const endPt = bw.points[bw.points.length - 1];

              return (
                <g
                  key={bw.id}
                  onMouseDown={(e) => {
                    if (e.button === 0 && tool === 'select') {
                      e.stopPropagation();
                      setContextMenu(null);
                      onSelect('boardWire', bw.id);
                    }
                  }}
                  onContextMenu={(e) => openWireContextMenu(e, bw)}
                  className={tool === 'select' ? 'cursor-pointer' : ''}
                >
                  <polyline points={pts} fill="none" stroke="transparent" strokeWidth={13} />
                  {/* Shadow */}
                  <polyline
                    points={pts}
                    fill="none"
                    stroke="#000000"
                    strokeWidth={6.5}
                    opacity={0.35}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {/* Outer insulation jacket */}
                  <polyline
                    points={pts}
                    fill="none"
                    stroke={isSelected ? '#22D3EE' : spec.strokeDark}
                    strokeWidth={5.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {/* Main wire color */}
                  <polyline
                    points={pts}
                    fill="none"
                    stroke={isSelected ? '#67E8F9' : spec.hex}
                    strokeWidth={3.4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {/* Live HIGH signal subtle highlight */}
                  {isHigh && (
                    <polyline
                      points={pts}
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth={1}
                      opacity={0.6}
                      strokeDasharray="4 4"
                      strokeLinecap="round"
                    />
                  )}
                  {/* Soldered pin endpoints */}
                  <circle cx={holePx(startPt.x)} cy={holePx(startPt.y)} r={3.6} fill="#E2E8F0" stroke="#475569" strokeWidth={1} />
                  <circle cx={holePx(endPt.x)} cy={holePx(endPt.y)} r={3.6} fill="#E2E8F0" stroke="#475569" strokeWidth={1} />
                </g>
              );
            })}

          {/* Ratsnest Airwires (live unrouted schematic connections) */}
          {showRatsnest &&
            netlist.ratsnest.map((rn) => (
              <line
                key={rn.id}
                x1={holePx(rn.from.x)}
                y1={holePx(rn.from.y)}
                x2={holePx(rn.to.x)}
                y2={holePx(rn.to.y)}
                stroke="#F59E0B"
                strokeWidth={1.4}
                strokeDasharray="4 4"
                opacity={0.8}
                className="pointer-events-none"
              />
            ))}

          {/* Active Wire Drawing Preview */}
          {wirePoints.length > 0 && hoverHole && (
            <polyline
              points={[...wirePoints, hoverHole].map((p) => `${holePx(p.x)},${holePx(p.y)}`).join(' ')}
              fill="none"
              stroke={activeColorSpec.hex}
              strokeWidth={3.5}
              strokeDasharray={wireLayer === 'bottom' ? '6 4' : undefined}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.85}
              className="pointer-events-none"
            />
          )}
        </g>
      </svg>

      {/* Right-click Context Menu */}
      <ContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />

      {/* Bottom-left Metric Coordinate & Ratsnest Status HUD */}
      <div className="absolute bottom-3 left-3 flex items-center gap-3 px-3 py-1.5 bg-[#0B0E17]/92 border border-slate-800 rounded text-xs font-mono text-slate-300 tabular-nums">
        <span className="text-emerald-300">
          {boardDef.shortName} ({project.perfboardWires.length} drátů)
        </span>
        <span className="text-slate-600" aria-hidden="true">·</span>
        <span>
          {hoverHole
            ? `PROKOV ${rowLabel(hoverHole.y)}${hoverHole.x + 1} (${(hoverHole.x * pitchMm).toFixed(2)} × ${(hoverHole.y * pitchMm).toFixed(2)} mm)`
            : `${cols}×${rows} · ${pitchMm.toFixed(2).replace('.', ',')} mm`}
        </span>
        <span className="text-slate-600" aria-hidden="true">·</span>
        <span className={netlist.ratsnest.length === 0 ? 'text-emerald-400' : 'text-amber-400'}>
          Ratsnest: {netlist.ratsnest.length} nepropojených ({routedPct} %)
        </span>
      </div>

      {/* Bottom-right Zoom Controls */}
      <div className="absolute bottom-3 right-3 flex items-center gap-1 bg-[#0B0E17]/92 border border-slate-800 rounded p-1">
        <button
          onClick={() => setZoom((z) => Math.max(0.2, z * 0.85))}
          className="px-2 py-1 text-xs font-mono text-slate-300 hover:bg-slate-800 rounded"
          title="Oddálit"
        >
          −
        </button>
        <button
          onClick={fitBoardToViewport}
          className="px-2 py-1 text-xs font-mono text-slate-300 hover:bg-slate-800 rounded"
          title="Přizpůsobit celou desku do okna"
        >
          Fit
        </button>
        <button
          onClick={() => setZoom((z) => Math.min(2.4, z * 1.15))}
          className="px-2 py-1 text-xs font-mono text-slate-300 hover:bg-slate-800 rounded"
          title="Přiblížit"
        >
          +
        </button>
      </div>
    </div>
  );
};
