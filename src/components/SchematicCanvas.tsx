import React, { useRef, useState } from 'react';
import { CircleDot, Code2, Copy, RotateCw, Tag, Trash2 } from 'lucide-react';
import {
  CircuitProject,
  ComponentDefinition,
  ComponentInstance,
  Point2D,
  SchematicJunction,
  SimulationSnapshot,
} from '../types/circuit';
import { ComputedNetlist, getSchematicPinWorldPos } from '../engine/netlist';
import {
  logicLevelColor,
  logicLevelGlyph,
  renderPrimitive,
  renderSchematicWidget,
} from './WidgetVisuals';
import { ContextMenu, ContextMenuState } from './ContextMenu';

export type SchematicTool = 'select' | 'wire' | 'junction' | 'label' | 'probe';

interface SchematicCanvasProps {
  project: CircuitProject;
  compMap: Map<string, ComponentDefinition>;
  netlist: ComputedNetlist;
  snapshot: SimulationSnapshot | null;
  tool: SchematicTool;
  selectedId: string | null;
  selectedType: 'component' | 'wire' | 'label' | 'junction' | null;
  showPinStates: boolean;
  onSelect: (type: 'component' | 'wire' | 'label' | 'junction' | null, id: string | null) => void;
  onMoveComponent: (instanceId: string, schX: number, schY: number) => void;
  onDropNewComponent: (defId: string, schX: number, schY: number) => void;
  onAddWire: (points: Point2D[]) => void;
  onToggleJunction: (x: number, y: number) => void;
  onDeleteJunction: (junctionId: string) => void;
  onAddNetLabel: (name: string, x: number, y: number) => void;
  onUpdateComponentConfig: (instanceId: string, patch: Record<string, unknown>) => void;
  onAttachProbe: (target: string, defaultLabel: string) => void;
  onRotateComponent: (instanceId: string) => void;
  onDuplicateComponent: (instanceId: string) => void;
  onDeleteComponent: (instanceId: string) => void;
  onDeleteWire: (wireId: string) => void;
  onDeleteNetLabel: (labelId: string) => void;
  onOpenInJsonStudio: (defId: string) => void;
}

const GRID = 20;

export const SchematicCanvas: React.FC<SchematicCanvasProps> = ({
  project,
  compMap,
  netlist,
  snapshot,
  tool,
  selectedId,
  selectedType,
  showPinStates,
  onSelect,
  onMoveComponent,
  onDropNewComponent,
  onAddWire,
  onToggleJunction,
  onDeleteJunction,
  onAddNetLabel,
  onUpdateComponentConfig,
  onAttachProbe,
  onRotateComponent,
  onDuplicateComponent,
  onDeleteComponent,
  onDeleteWire,
  onDeleteNetLabel,
  onOpenInJsonStudio,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [pan, setPan] = useState<Point2D>({ x: 30, y: 20 });
  const [zoom, setZoom] = useState<number>(1);
  const [cursorGrid, setCursorGrid] = useState<Point2D>({ x: 0, y: 0 });
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  // Dragging component state
  const [dragComp, setDragComp] = useState<{
    id: string;
    startMouseGrid: Point2D;
    origX: number;
    origY: number;
  } | null>(null);

  // Panning state
  const [panning, setPanning] = useState<{
    startClient: Point2D;
    origPan: Point2D;
  } | null>(null);

  // Wire drawing state
  const [wirePoints, setWirePoints] = useState<Point2D[]>([]);
  const [bendHorizontalFirst, setBendHorizontalFirst] = useState(true);

  // Net label inline prompt state
  const [labelPrompt, setLabelPrompt] = useState<{ x: number; y: number; text: string } | null>(null);

  const clientToGrid = (clientX: number, clientY: number): Point2D => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const worldX = (clientX - rect.left - pan.x) / zoom;
    const worldY = (clientY - rect.top - pan.y) / zoom;
    return {
      x: Math.round(worldX / GRID),
      y: Math.round(worldY / GRID),
    };
  };

  const getOrthoNextPoints = (from: Point2D, to: Point2D): Point2D[] => {
    if (from.x === to.x || from.y === to.y) return [to];
    const corner = bendHorizontalFirst ? { x: to.x, y: from.y } : { x: from.x, y: to.y };
    return [corner, to];
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    const nextZoom = Math.min(2.4, Math.max(0.45, zoom * factor));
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
    const g = clientToGrid(e.clientX, e.clientY);
    setCursorGrid(g);

    if (panning) {
      setPan({
        x: panning.origPan.x + (e.clientX - panning.startClient.x),
        y: panning.origPan.y + (e.clientY - panning.startClient.y),
      });
      return;
    }

    if (dragComp) {
      const dx = g.x - dragComp.startMouseGrid.x;
      const dy = g.y - dragComp.startMouseGrid.y;
      onMoveComponent(dragComp.id, dragComp.origX + dx, dragComp.origY + dy);
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    // Middle mouse or Alt+Left -> Pan
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      setPanning({ startClient: { x: e.clientX, y: e.clientY }, origPan: pan });
      return;
    }

    // Right click flips bend direction or cancels wire
    if (e.button === 2) {
      e.preventDefault();
      if (wirePoints.length > 0) {
        setBendHorizontalFirst((v) => !v);
      }
      return;
    }

    const g = clientToGrid(e.clientX, e.clientY);
    setContextMenu(null);

    if (tool === 'wire') {
      if (wirePoints.length === 0) {
        setWirePoints([g]);
      } else {
        const last = wirePoints[wirePoints.length - 1];
        if (last.x === g.x && last.y === g.y) {
          if (wirePoints.length >= 2) onAddWire(wirePoints);
          setWirePoints([]);
          return;
        }
        const added = getOrthoNextPoints(last, g);
        const combined = [...wirePoints, ...added];

        // If user clicked directly on a pin or an explicit user junction, finish the wire automatically
        const hitPin = project.components.some((inst) => {
          const def = compMap.get(inst.defId);
          if (!def) return false;
          return def.pins.some((p) => {
            const wp = getSchematicPinWorldPos(inst, def, p);
            return wp.x === g.x && wp.y === g.y;
          });
        });
        const hitJunction = (project.schematicJunctions ?? []).some(
          (j) => j.x === g.x && j.y === g.y,
        );

        if (hitPin || hitJunction) {
          onAddWire(combined);
          setWirePoints([]);
        } else {
          setWirePoints(combined);
        }
      }
      return;
    }

    if (tool === 'junction') {
      onToggleJunction(g.x, g.y);
      return;
    }

    if (tool === 'label') {
      setLabelPrompt({ x: g.x, y: g.y, text: 'NET1' });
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
      onAddWire(wirePoints);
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
    const g = clientToGrid(e.clientX, e.clientY);
    onDropNewComponent(defId, g.x, g.y);
  };

  const getBodyTransform = (inst: ComponentInstance, def: ComponentDefinition): string => {
    const wPx = def.schematicVisual.width * GRID;
    const hPx = def.schematicVisual.height * GRID;
    const tx = inst.schX * GRID;
    const ty = inst.schY * GRID;
    switch (inst.schRotation) {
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

  const previewWirePoints: Point2D[] =
    wirePoints.length > 0
      ? [...wirePoints, ...getOrthoNextPoints(wirePoints[wirePoints.length - 1], cursorGrid)]
      : [];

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
          label: 'Otočit o 90°',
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
        { kind: 'divider', id: 'div-1' },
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

  const openWireContextMenu = (e: React.MouseEvent, wireId: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (wirePoints.length > 0) return;
    const g = clientToGrid(e.clientX, e.clientY);
    onSelect('wire', wireId);
    const netId = netlist.schWireToNetId[wireId];
    const netName = netId ? netlist.nets.find((n) => n.id === netId)?.name ?? netId : 'Nepřipojený';
    const existingJunc = (project.schematicJunctions ?? []).find(
      (j) => j.x === g.x && j.y === g.y,
    );

    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      title: 'Vodič schématu',
      subtitle: `Síť: ${netName} · bod (${g.x}, ${g.y})`,
      items: [
        {
          kind: 'action',
          id: 'toggle-junction',
          label: existingJunc
            ? `Odebrat uzel v bodě (${g.x}, ${g.y})`
            : `Přidat uzel v bodě (${g.x}, ${g.y})`,
          icon: <CircleDot className="w-3.5 h-3.5" />,
          shortcut: 'J',
          accent: !existingJunc,
          onClick: () => onToggleJunction(g.x, g.y),
        },
        {
          kind: 'action',
          id: 'add-label',
          label: 'Vložit štítek sítě zde',
          icon: <Tag className="w-3.5 h-3.5" />,
          onClick: () => setLabelPrompt({ x: g.x, y: g.y, text: netName.startsWith('N') ? 'NET1' : netName }),
        },
        { kind: 'divider', id: 'div-w' },
        {
          kind: 'action',
          id: 'delete-wire',
          label: 'Smazat vodič',
          icon: <Trash2 className="w-3.5 h-3.5" />,
          shortcut: 'Del',
          danger: true,
          onClick: () => onDeleteWire(wireId),
        },
      ],
    });
  };

  const openJunctionContextMenu = (e: React.MouseEvent, j: SchematicJunction) => {
    e.preventDefault();
    e.stopPropagation();
    if (wirePoints.length > 0) return;
    onSelect('junction', j.id);
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      title: 'Uzel vodičů (Junction)',
      subtitle: `Grid: ${j.x}, ${j.y}`,
      items: [
        {
          kind: 'action',
          id: 'label-junc',
          label: 'Vložit štítek sítě na uzel',
          icon: <Tag className="w-3.5 h-3.5" />,
          onClick: () => setLabelPrompt({ x: j.x, y: j.y, text: 'NET1' }),
        },
        { kind: 'divider', id: 'div-j' },
        {
          kind: 'action',
          id: 'remove-junc',
          label: 'Odebrat uzel (rozpojit vodiče)',
          icon: <Trash2 className="w-3.5 h-3.5" />,
          shortcut: 'Del',
          danger: true,
          onClick: () => onDeleteJunction(j.id),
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
            : tool === 'wire' || tool === 'junction' || tool === 'label' || tool === 'probe'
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
        <defs>
          <pattern
            id="sch-grid-minor"
            width={GRID * zoom}
            height={GRID * zoom}
            patternUnits="userSpaceOnUse"
            x={pan.x % (GRID * zoom)}
            y={pan.y % (GRID * zoom)}
          >
            <circle cx={0.8} cy={0.8} r={0.85} fill="#1E293B" />
          </pattern>
          <pattern
            id="sch-grid-major"
            width={GRID * 5 * zoom}
            height={GRID * 5 * zoom}
            patternUnits="userSpaceOnUse"
            x={pan.x % (GRID * 5 * zoom)}
            y={pan.y % (GRID * 5 * zoom)}
          >
            <path
              d={`M ${GRID * 5 * zoom} 0 L 0 0 0 ${GRID * 5 * zoom}`}
              fill="none"
              stroke="#121A2A"
              strokeWidth={1}
            />
          </pattern>
        </defs>

        <rect width="100%" height="100%" fill="url(#sch-grid-major)" />
        <rect width="100%" height="100%" fill="url(#sch-grid-minor)" />

        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* Schematic Wires */}
          {project.schematicWires.map((wire) => {
            const netId = netlist.schWireToNetId[wire.id];
            const level = netId && snapshot ? snapshot.netLevels[netId] : undefined;
            const isSelected = selectedType === 'wire' && selectedId === wire.id;
            const stroke = isSelected
              ? '#06B6D4'
              : level === '1'
                ? '#10B981'
                : level === 'X'
                  ? '#F43F5E'
                  : level === '0'
                    ? '#475569'
                    : '#38BDF8';
            const ptsStr = wire.points.map((p) => `${p.x * GRID},${p.y * GRID}`).join(' ');
            return (
              <g
                key={wire.id}
                onMouseDown={(e) => {
                  if (e.button === 0 && tool === 'select') {
                    e.stopPropagation();
                    setContextMenu(null);
                    onSelect('wire', wire.id);
                  }
                }}
                onContextMenu={(e) => openWireContextMenu(e, wire.id)}
                className={tool === 'select' ? 'cursor-pointer' : ''}
              >
                {/* Invisible thick hit line */}
                <polyline points={ptsStr} fill="none" stroke="transparent" strokeWidth={11} />
                {level === '1' && (
                  <polyline
                    points={ptsStr}
                    fill="none"
                    stroke="#10B981"
                    strokeWidth={5}
                    opacity={0.18}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                <polyline
                  points={ptsStr}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isSelected ? 2.8 : 2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            );
          })}

          {/* Explicit user-defined Junction dots (uzly) */}
          {netlist.junctions.map((j) => {
            const jNetId = netlist.junctionToNetId[j.id];
            const jLevel = jNetId && snapshot ? snapshot.netLevels[jNetId] : undefined;
            const isSelected = selectedType === 'junction' && selectedId === j.id;
            const fillCol = isSelected
              ? '#22D3EE'
              : jLevel === '1'
                ? '#10B981'
                : jLevel === 'X'
                  ? '#F43F5E'
                  : jLevel === '0'
                    ? '#94A3B8'
                    : '#38BDF8';
            return (
              <g
                key={j.id}
                onMouseDown={(e) => {
                  if (e.button !== 0) return;
                  if (tool === 'select') {
                    e.stopPropagation();
                    setContextMenu(null);
                    onSelect('junction', j.id);
                  } else if (tool === 'junction') {
                    e.stopPropagation();
                    onToggleJunction(j.x, j.y);
                  }
                }}
                onContextMenu={(e) => openJunctionContextMenu(e, j)}
                className={tool === 'select' || tool === 'junction' ? 'cursor-pointer' : ''}
              >
                <circle cx={j.x * GRID} cy={j.y * GRID} r={8} fill="transparent" />
                {isSelected && (
                  <circle
                    cx={j.x * GRID}
                    cy={j.y * GRID}
                    r={6.5}
                    fill="none"
                    stroke="#22D3EE"
                    strokeWidth={1.3}
                    strokeDasharray="2 1.5"
                  />
                )}
                <circle
                  cx={j.x * GRID}
                  cy={j.y * GRID}
                  r={4.2}
                  fill={fillCol}
                  stroke="#07090E"
                  strokeWidth={1.2}
                />
              </g>
            );
          })}

          {/* Active Wire Preview */}
          {previewWirePoints.length >= 2 && (
            <polyline
              points={previewWirePoints.map((p) => `${p.x * GRID},${p.y * GRID}`).join(' ')}
              fill="none"
              stroke="#06B6D4"
              strokeWidth={2}
              strokeDasharray="5 3"
              className="pointer-events-none"
            />
          )}

          {/* Components */}
          {project.components.map((inst) => {
            const def = compMap.get(inst.defId);
            if (!def) return null;
            const isSelected = selectedType === 'component' && selectedId === inst.instanceId;
            const instState = snapshot?.instanceStates[inst.instanceId] ?? {};
            const wPx = def.schematicVisual.width * GRID;
            const hPx = def.schematicVisual.height * GRID;

            return (
              <g key={inst.instanceId}>
                {/* Component Body (rotated) */}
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
                        startMouseGrid: clientToGrid(e.clientX, e.clientY),
                        origX: inst.schX,
                        origY: inst.schY,
                      });
                    }
                  }}
                  onContextMenu={(e) => openComponentContextMenu(e, inst, def)}
                  className={tool === 'select' ? 'cursor-move' : ''}
                >
                  {isSelected && (
                    <rect
                      x={-3}
                      y={-3}
                      width={wPx + 6}
                      height={hPx + 6}
                      rx={5}
                      fill="none"
                      stroke="#06B6D4"
                      strokeWidth={1.6}
                      strokeDasharray="4 2"
                    />
                  )}

                  {/* Designator above body */}
                  <text
                    x={wPx / 2}
                    y={-6}
                    fontSize={10}
                    fill={isSelected ? '#22D3EE' : '#94A3B8'}
                    textAnchor="middle"
                    fontFamily="IBM Plex Mono, monospace"
                    fontWeight="bold"
                    className="select-none pointer-events-none"
                  >
                    {inst.designator}
                  </text>

                  {/* JSON-defined vector primitives */}
                  {def.schematicVisual.primitives.map((p, idx) => renderPrimitive(p, idx))}

                  {/* Pin stubs & pin names */}
                  {def.pins.map((pin) => {
                    const px = pin.schX * GRID;
                    const py = pin.schY * GRID;
                    const stubLen = 10;
                    const x2 =
                      pin.side === 'left'
                        ? px + stubLen
                        : pin.side === 'right'
                          ? px - stubLen
                          : px;
                    const y2 =
                      pin.side === 'top'
                        ? py + stubLen
                        : pin.side === 'bottom'
                          ? py - stubLen
                          : py;
                    const textX =
                      pin.side === 'left'
                        ? px + 14
                        : pin.side === 'right'
                          ? px - 14
                          : px;
                    const textY =
                      pin.side === 'top'
                        ? py + 19
                        : pin.side === 'bottom'
                          ? py - 14
                          : py + 3;
                    const anchor =
                      pin.side === 'left' ? 'start' : pin.side === 'right' ? 'end' : 'middle';
                    const lvl = snapshot?.pinLevels[`${inst.instanceId}:${pin.id}`];

                    return (
                      <g key={pin.id}>
                        <line
                          x1={px}
                          y1={py}
                          x2={x2}
                          y2={y2}
                          stroke={logicLevelColor(lvl)}
                          strokeWidth={1.6}
                        />
                        {def.pins.length > 1 && (
                          <text
                            x={textX}
                            y={textY}
                            fontSize={8.5}
                            fill="#CBD5E1"
                            textAnchor={anchor}
                            fontFamily="IBM Plex Mono, monospace"
                            className="pointer-events-none"
                          >
                            {pin.name}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {/* Dynamic Interactive Widget (LED, 7-Seg, DIP switch, Button, etc.) */}
                  {renderSchematicWidget(def, inst, instState, onUpdateComponentConfig)}
                </g>

                {/* World-space Pin Terminals & Live Logic Badges (upright text even when rotated) */}
                {def.pins.map((pin) => {
                  const wp = getSchematicPinWorldPos(inst, def, pin);
                  const wx = wp.x * GRID;
                  const wy = wp.y * GRID;
                  const pKey = `${inst.instanceId}:${pin.id}`;
                  const lvl = snapshot?.pinLevels[pKey];
                  const col = logicLevelColor(lvl);
                  const isProbedScope = project.scopeProbes.find(
                    (p) => p.enabled && p.target === pKey,
                  );
                  const isProbedLa = project.analyzerChannels.find(
                    (c) => c.enabled && c.target === pKey,
                  );

                  return (
                    <g
                      key={`term-${pin.id}`}
                      onMouseDown={(e) => {
                        if (tool === 'probe') {
                          e.stopPropagation();
                          onAttachProbe(pKey, `${inst.designator}.${pin.name}`);
                        }
                      }}
                      className={tool === 'probe' ? 'cursor-pointer' : ''}
                    >
                      <circle
                        cx={wx}
                        cy={wy}
                        r={tool === 'wire' || tool === 'probe' ? 5 : 3.2}
                        fill={lvl === '1' ? '#10B981' : '#0B0E17'}
                        stroke={col}
                        strokeWidth={1.5}
                      />
                      {showPinStates && lvl && (
                        <text
                          x={wx}
                          y={wy - 6}
                          fontSize={7.5}
                          fill={col}
                          textAnchor="middle"
                          fontFamily="IBM Plex Mono, monospace"
                          fontWeight="bold"
                          className="pointer-events-none"
                        >
                          {logicLevelGlyph(lvl)}
                        </text>
                      )}
                      {isProbedScope && (
                        <g className="pointer-events-none">
                          <circle cx={wx} cy={wy} r={6.5} fill="none" stroke={isProbedScope.color} strokeWidth={1.5} />
                          <text
                            x={wx + 8}
                            y={wy - 6}
                            fontSize={7.5}
                            fill={isProbedScope.color}
                            fontFamily="IBM Plex Mono, monospace"
                            fontWeight="bold"
                          >
                            CH{isProbedScope.channel + 1}
                          </text>
                        </g>
                      )}
                      {!isProbedScope && isProbedLa && (
                        <circle
                          cx={wx}
                          cy={wy}
                          r={5.5}
                          fill="none"
                          stroke={isProbedLa.color}
                          strokeWidth={1.2}
                          strokeDasharray="2 1.5"
                          className="pointer-events-none"
                        />
                      )}
                    </g>
                  );
                })}
              </g>
            );
          })}

          {/* Net Labels */}
          {project.netLabels.map((lbl) => {
            const isSelected = selectedType === 'label' && selectedId === lbl.id;
            const lx = lbl.x * GRID;
            const ly = lbl.y * GRID;
            return (
              <g
                key={lbl.id}
                transform={`translate(${lx}, ${ly})`}
                onMouseDown={(e) => {
                  if (e.button === 0 && tool === 'select') {
                    e.stopPropagation();
                    setContextMenu(null);
                    onSelect('label', lbl.id);
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (wirePoints.length > 0) return;
                  onSelect('label', lbl.id);
                  setContextMenu({
                    x: e.clientX,
                    y: e.clientY,
                    title: `Štítek sítě: ${lbl.name}`,
                    subtitle: `Pozice: ${lbl.x}, ${lbl.y}`,
                    items: [
                      {
                        kind: 'action',
                        id: 'del-label',
                        label: 'Smazat štítek',
                        icon: <Trash2 className="w-3.5 h-3.5" />,
                        shortcut: 'Del',
                        danger: true,
                        onClick: () => onDeleteNetLabel(lbl.id),
                      },
                    ],
                  });
                }}
                className="cursor-pointer"
              >
                <polygon
                  points="0,0 7,-7 40,-7 40,7 7,7"
                  fill={isSelected ? '#0E7490' : '#162033'}
                  stroke={isSelected ? '#22D3EE' : '#F59E0B'}
                  strokeWidth={1.2}
                />
                <text
                  x={10}
                  y={3}
                  fontSize={8.5}
                  fill="#FDE68A"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight="bold"
                  className="pointer-events-none"
                >
                  {lbl.name}
                </text>
              </g>
            );
          })}

          {/* Snap Cursor indicator for wire/junction/label tools */}
          {(tool === 'wire' || tool === 'label' || tool === 'junction') && (
            <circle
              cx={cursorGrid.x * GRID}
              cy={cursorGrid.y * GRID}
              r={tool === 'junction' ? 4.5 : 4}
              fill={tool === 'junction' ? 'rgba(16, 185, 129, 0.35)' : 'none'}
              stroke={tool === 'junction' ? '#10B981' : '#06B6D4'}
              strokeWidth={1.4}
              className="pointer-events-none"
            />
          )}
        </g>
      </svg>

      {/* Right-click Context Menu */}
      <ContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />

      {/* Inline Net Label Modal */}
      {labelPrompt && (
        <div
          className="absolute top-12 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 bg-[#111622] border border-cyan-500/50 rounded-md px-3 py-2 shadow-xl"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <span className="text-xs text-slate-400 font-mono">Název uzlu:</span>
          <input
            type="text"
            autoFocus
            value={labelPrompt.text}
            onChange={(e) => setLabelPrompt({ ...labelPrompt, text: e.target.value.toUpperCase() })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && labelPrompt.text.trim()) {
                onAddNetLabel(labelPrompt.text.trim(), labelPrompt.x, labelPrompt.y);
                setLabelPrompt(null);
              } else if (e.key === 'Escape') {
                setLabelPrompt(null);
              }
            }}
            className="w-28 bg-[#07090E] border border-slate-700 rounded px-2 py-1 text-xs font-mono text-amber-300 focus:outline-none focus:border-cyan-500"
          />
          <button
            onClick={() => {
              if (labelPrompt.text.trim()) {
                onAddNetLabel(labelPrompt.text.trim(), labelPrompt.x, labelPrompt.y);
              }
              setLabelPrompt(null);
            }}
            className="px-2.5 py-1 text-xs font-medium bg-cyan-600 hover:bg-cyan-500 text-white rounded"
          >
            Přidat
          </button>
          <button
            onClick={() => setLabelPrompt(null)}
            className="px-2 py-1 text-xs text-slate-400 hover:text-slate-200"
          >
            Zrušit
          </button>
        </div>
      )}

      {/* Bottom-left Laboratory Coordinate & Zoom HUD */}
      <div className="absolute bottom-3 left-3 flex items-center gap-3 px-3 py-1.5 bg-[#0B0E17]/90 border border-slate-800 rounded text-xs font-mono text-slate-400 tabular-nums">
        <span className="text-cyan-300">SIMULACE: SCHÉMA</span>
        <span aria-hidden="true">·</span>
        <span>
          GRID: {cursorGrid.x}, {cursorGrid.y}
        </span>
        <span aria-hidden="true">·</span>
        <span>{Math.round(zoom * 100)}%</span>
        <span aria-hidden="true">·</span>
        <span>
          {tool === 'wire'
            ? wirePoints.length > 0
              ? 'Klik: roh / Pin či uzel: konec / Pravé: směr'
              : 'Kliknutím začněte vodič (křížení se samo nespojuje)'
            : tool === 'junction'
              ? 'Kliknutím na křížení přidáte/odeberete propojovací uzel'
              : tool === 'probe'
                ? 'Klikněte na pin pro připojení sondy'
                : tool === 'label'
                  ? 'Klikněte na uzel či vodič pro vložení štítku'
                  : 'Pravý klik na součástku/vodič: menu · R: otočit · J: uzel'}
        </span>
      </div>

      {/* Bottom-right Zoom Controls */}
      <div className="absolute bottom-3 right-3 flex items-center gap-1 bg-[#0B0E17]/90 border border-slate-800 rounded p-1">
        <button
          onClick={() => setZoom((z) => Math.max(0.45, z * 0.85))}
          className="px-2 py-1 text-xs font-mono text-slate-300 hover:bg-slate-800 rounded"
          title="Oddálit"
        >
          −
        </button>
        <button
          onClick={() => {
            setZoom(1);
            setPan({ x: 30, y: 20 });
          }}
          className="px-2 py-1 text-xs font-mono text-slate-300 hover:bg-slate-800 rounded"
          title="Reset pohledu"
        >
          1:1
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
