import {
  CircuitProject,
  ComponentDefinition,
  ComponentInstance,
  NetInfo,
  PerfboardBoardSpec,
  PinDefinition,
  Point2D,
  RatsnestLine,
  SchematicJunction,
  SchematicWire,
} from '../types/circuit';
import { expandBoardCopperTraces, getActiveBoardDef } from '../data/componentLibrary';

export function getSchematicPinWorldPos(
  inst: ComponentInstance,
  def: ComponentDefinition,
  pin: PinDefinition,
): Point2D {
  const w = def.schematicVisual.width;
  const h = def.schematicVisual.height;
  switch (inst.schRotation) {
    case 90:
      return { x: inst.schX + h - pin.schY, y: inst.schY + pin.schX };
    case 180:
      return { x: inst.schX + w - pin.schX, y: inst.schY + h - pin.schY };
    case 270:
      return { x: inst.schX + pin.schY, y: inst.schY + w - pin.schX };
    default:
      return { x: inst.schX + pin.schX, y: inst.schY + pin.schY };
  }
}

export function getPerfboardPinHolePos(
  inst: ComponentInstance,
  def: ComponentDefinition,
  pin: PinDefinition,
): Point2D {
  const w = def.perfboardVisual.widthHoles;
  const h = def.perfboardVisual.heightHoles;
  switch (inst.boardRotation) {
    case 90:
      return { x: inst.boardX + h - pin.holeY, y: inst.boardY + pin.holeX };
    case 180:
      return { x: inst.boardX + w - pin.holeX, y: inst.boardY + h - pin.holeY };
    case 270:
      return { x: inst.boardX + pin.holeY, y: inst.boardY + w - pin.holeX };
    default:
      return { x: inst.boardX + pin.holeX, y: inst.boardY + pin.holeY };
  }
}

class UnionFind {
  private parent = new Map<string, string>();

  public add(x: string): void {
    if (!this.parent.has(x)) this.parent.set(x, x);
  }

  public find(x: string): string {
    this.add(x);
    let root = x;
    while (this.parent.get(root) !== root) {
      root = this.parent.get(root)!;
    }
    let curr = x;
    while (curr !== root) {
      const next = this.parent.get(curr)!;
      this.parent.set(curr, root);
      curr = next;
    }
    return root;
  }

  public union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) {
      this.parent.set(ra, rb);
    }
  }
}

function ptKey(p: Point2D): string {
  return `${Math.round(p.x)},${Math.round(p.y)}`;
}

function pointOnSegment(p: Point2D, a: Point2D, b: Point2D): boolean {
  const px = Math.round(p.x);
  const py = Math.round(p.y);
  const ax = Math.round(a.x);
  const ay = Math.round(a.y);
  const bx = Math.round(b.x);
  const by = Math.round(b.y);
  if (ax === bx && px === ax) {
    return py >= Math.min(ay, by) && py <= Math.max(ay, by);
  }
  if (ay === by && py === ay) {
    return px >= Math.min(ax, bx) && px <= Math.max(ax, bx);
  }
  const cross = (py - ay) * (bx - ax) - (px - ax) * (by - ay);
  if (Math.abs(cross) > 0.01) return false;
  return (
    px >= Math.min(ax, bx) &&
    px <= Math.max(ax, bx) &&
    py >= Math.min(ay, by) &&
    py <= Math.max(ay, by)
  );
}

export interface ComputedNetlist {
  nets: NetInfo[];
  pinToNetId: Record<string, string>;
  schWireToNetId: Record<string, string>;
  boardWireToNetId: Record<string, string>;
  boardTraceToNetId: Record<string, string>;
  junctionToNetId: Record<string, string>;
  ratsnest: RatsnestLine[];
  routedStats: { totalPairs: number; routedPairs: number };
  junctions: SchematicJunction[];
}

export interface DualComputedNetlists {
  /** Strictly schematic-only electrical netlist */
  schematic: ComputedNetlist;
  /** Strictly perfboard-only physical electrical netlist */
  perfboard: ComputedNetlist;
}

interface PinMeta {
  pinKey: string;
  instanceId: string;
  pinId: string;
  designator: string;
  pinName: string;
  schPt: Point2D;
  boardPt: Point2D;
}

function buildNetInfoList(
  uf: UnionFind,
  pinMeta: PinMeta[],
  rootToLabel?: Map<string, string>,
): {
  nets: NetInfo[];
  pinToNetId: Record<string, string>;
  rootToNetId: Map<string, string>;
} {
  const netGroups = new Map<string, PinMeta[]>();
  for (const pm of pinMeta) {
    const r = uf.find(pm.pinKey);
    const list = netGroups.get(r);
    if (list) list.push(pm);
    else netGroups.set(r, [pm]);
  }

  const nets: NetInfo[] = [];
  const pinToNetId: Record<string, string> = {};
  const rootToNetId = new Map<string, string>();
  let netCounter = 1;

  for (const [root, pins] of netGroups.entries()) {
    const netId = `N${netCounter++}`;
    const explicitLabel = rootToLabel?.get(root);
    const powerPin = pins.find((p) => p.pinName === 'VCC' || p.pinName === '+5V');
    const gndPin = pins.find((p) => p.pinName === 'GND');
    const autoName = explicitLabel
      ? explicitLabel
      : powerPin
        ? 'VCC'
        : gndPin
          ? 'GND'
          : pins.length > 0
            ? `${pins[0].designator}.${pins[0].pinName}`
            : netId;

    rootToNetId.set(root, netId);
    for (const pm of pins) {
      pinToNetId[pm.pinKey] = netId;
    }
    nets.push({
      id: netId,
      name: autoName,
      pins: pins.map((p) => ({
        instanceId: p.instanceId,
        pinId: p.pinId,
        designator: p.designator,
        pinName: p.pinName,
      })),
      level: 'Z',
      conflict: false,
    });
  }

  return { nets, pinToNetId, rootToNetId };
}

export function computeDualNetlists(
  project: CircuitProject,
  compMap: Map<string, ComponentDefinition>,
): DualComputedNetlists {
  const schUf = new UnionFind();
  const pinMeta: PinMeta[] = [];
  const pinsBySchPt = new Map<string, string[]>();

  for (const inst of project.components) {
    const def = compMap.get(inst.defId);
    if (!def) continue;
    for (const pin of def.pins) {
      const schPt = getSchematicPinWorldPos(inst, def, pin);
      const boardPt = getPerfboardPinHolePos(inst, def, pin);
      const pinKey = `${inst.instanceId}:${pin.id}`;
      schUf.add(pinKey);
      const pk = ptKey(schPt);
      const existingPins = pinsBySchPt.get(pk);
      if (existingPins) {
        // Two component pins placed directly on the same grid coordinate connect
        schUf.union(pinKey, existingPins[0]);
        existingPins.push(pinKey);
      } else {
        pinsBySchPt.set(pk, [pinKey]);
      }
      pinMeta.push({
        pinKey,
        instanceId: inst.instanceId,
        pinId: pin.id,
        designator: inst.designator,
        pinName: pin.name,
        schPt,
        boardPt,
      });
    }
  }

  // 1. Schematic wires: strictly isolated conductors!
  //    Crossing or touching wires NEVER connect automatically unless the user places a SchematicJunction.
  //    Wire endpoints connect directly to component pins located at those endpoints.
  const segments: Array<{ wireId: string; a: Point2D; b: Point2D }> = [];
  for (const wire of project.schematicWires) {
    if (wire.points.length < 2) continue;
    const wireKey = `swire:${wire.id}`;
    schUf.add(wireKey);

    const startPinList = pinsBySchPt.get(ptKey(wire.points[0]));
    if (startPinList && startPinList.length > 0) {
      schUf.union(wireKey, startPinList[0]);
    }
    const endPinList = pinsBySchPt.get(ptKey(wire.points[wire.points.length - 1]));
    if (endPinList && endPinList.length > 0) {
      schUf.union(wireKey, endPinList[0]);
    }

    for (let i = 1; i < wire.points.length; i++) {
      segments.push({ wireId: wire.id, a: wire.points[i - 1], b: wire.points[i] });
    }
  }

  // 2. Explicit user-defined schematic junctions (uzly): connect all wires/pins at the junction coordinate
  const explicitJunctions: SchematicJunction[] = project.schematicJunctions ?? [];
  const junctionByPt = new Map<string, SchematicJunction>();
  for (const j of explicitJunctions) {
    const jKey = `junc:${j.id}`;
    schUf.add(jKey);
    junctionByPt.set(ptKey(j), j);

    const jPins = pinsBySchPt.get(ptKey(j));
    if (jPins && jPins.length > 0) {
      schUf.union(jKey, jPins[0]);
    }
    for (const seg of segments) {
      if (pointOnSegment(j, seg.a, seg.b)) {
        schUf.union(jKey, `swire:${seg.wireId}`);
      }
    }
  }

  // 3. Net Labels: connect to pins/junctions at their coordinate, or to a single wire underneath (never shorting unjoined crossings)
  for (const lbl of project.netLabels) {
    const norm = lbl.name.trim().toUpperCase();
    if (!norm) continue;
    const lblKey = `label:${norm}`;
    schUf.add(lblKey);
    const lpt: Point2D = { x: lbl.x, y: lbl.y };
    const lk = ptKey(lpt);

    const lPins = pinsBySchPt.get(lk);
    if (lPins && lPins.length > 0) {
      schUf.union(lblKey, lPins[0]);
    }
    const lJunc = junctionByPt.get(lk);
    if (lJunc) {
      schUf.union(lblKey, `junc:${lJunc.id}`);
    } else {
      const hitWireIds = new Set<string>();
      for (const seg of segments) {
        if (pointOnSegment(lpt, seg.a, seg.b)) {
          hitWireIds.add(seg.wireId);
        }
      }
      // Only bind label directly to a wire if unambiguous (1 wire at this point)
      if (hitWireIds.size === 1) {
        const onlyWireId = Array.from(hitWireIds)[0];
        schUf.union(lblKey, `swire:${onlyWireId}`);
      }
    }
  }

  const schRootToLabel = new Map<string, string>();
  for (const lbl of project.netLabels) {
    const norm = lbl.name.trim().toUpperCase();
    if (!norm) continue;
    schRootToLabel.set(schUf.find(`label:${norm}`), norm);
  }

  const schBuilt = buildNetInfoList(schUf, pinMeta, schRootToLabel);
  const schWireToNetId: Record<string, string> = {};
  for (const wire of project.schematicWires) {
    const r = schUf.find(`swire:${wire.id}`);
    const nid = schBuilt.rootToNetId.get(r);
    if (nid) schWireToNetId[wire.id] = nid;
  }
  const junctionToNetId: Record<string, string> = {};
  for (const j of explicitJunctions) {
    const r = schUf.find(`junc:${j.id}`);
    const nid = schBuilt.rootToNetId.get(r);
    if (nid) junctionToNetId[j.id] = nid;
  }

  // 2. Perfboard-only physical UnionFind (strictly board JSON copper traces + physical holes + perfboardWires)
  const boardUf = new UnionFind();
  const activeBoardDef = getActiveBoardDef(project, compMap);
  const expandedBoardTraces = activeBoardDef.boardSpec
    ? expandBoardCopperTraces(activeBoardDef.boardSpec)
    : [];

  for (const tr of expandedBoardTraces) {
    const trKey = `btrace:${tr.id}`;
    boardUf.add(trKey);
    for (const h of tr.holes) {
      boardUf.union(trKey, `hole:${ptKey(h)}`);
    }
  }

  for (const pm of pinMeta) {
    boardUf.union(pm.pinKey, `hole:${ptKey(pm.boardPt)}`);
  }
  for (const bw of project.perfboardWires) {
    if (bw.points.length < 2) continue;
    const bwKey = `bwire:${bw.id}`;
    boardUf.add(bwKey);
    if (bw.layer === 'top') {
      // Insulated top jumper wire ONLY makes electrical contact at its two soldered endpoints
      boardUf.union(bwKey, `hole:${ptKey(bw.points[0])}`);
      boardUf.union(bwKey, `hole:${ptKey(bw.points[bw.points.length - 1])}`);
    } else {
      // Bare bottom-layer solder trace connects every vertex hole it is soldered to
      for (const pt of bw.points) {
        boardUf.union(bwKey, `hole:${ptKey(pt)}`);
      }
    }
  }

  const boardBuilt = buildNetInfoList(boardUf, pinMeta);
  const boardWireToNetId: Record<string, string> = {};
  for (const bw of project.perfboardWires) {
    const r = boardUf.find(`bwire:${bw.id}`);
    const nid = boardBuilt.rootToNetId.get(r);
    if (nid) boardWireToNetId[bw.id] = nid;
  }
  const boardTraceToNetId: Record<string, string> = {};
  for (const tr of expandedBoardTraces) {
    if (!tr.id) continue;
    const r = boardUf.find(`btrace:${tr.id}`);
    const nid = boardBuilt.rootToNetId.get(r);
    if (nid) boardTraceToNetId[tr.id] = nid;
  }

  // 3. Ratsnest Airwires (compare Schematic net groups vs Perfboard physical islands)
  const schNetPins = new Map<string, PinMeta[]>();
  for (const pm of pinMeta) {
    const sr = schUf.find(pm.pinKey);
    const list = schNetPins.get(sr);
    if (list) list.push(pm);
    else schNetPins.set(sr, [pm]);
  }

  const ratsnest: RatsnestLine[] = [];
  let totalPairs = 0;
  let routedPairs = 0;

  for (const [, pins] of schNetPins.entries()) {
    if (pins.length < 2) continue;
    const netId = schBuilt.pinToNetId[pins[0].pinKey] ?? 'N';
    const netName = schBuilt.nets.find((n) => n.id === netId)?.name ?? netId;

    const islandMap = new Map<string, PinMeta[]>();
    for (const pm of pins) {
      const br = boardUf.find(pm.pinKey);
      const list = islandMap.get(br);
      if (list) list.push(pm);
      else islandMap.set(br, [pm]);
    }

    const islands = Array.from(islandMap.values());
    const neededEdges = pins.length - 1;
    const unroutedEdges = islands.length - 1;
    totalPairs += neededEdges;
    routedPairs += Math.max(0, neededEdges - unroutedEdges);

    if (islands.length <= 1) continue;

    // Prim's MST between perfboard islands
    const connected = new Set<number>([0]);
    while (connected.size < islands.length) {
      let bestDist = Infinity;
      let bestFrom: Point2D | null = null;
      let bestTo: Point2D | null = null;
      let bestIslandIdx = -1;

      for (const ci of connected) {
        for (let j = 0; j < islands.length; j++) {
          if (connected.has(j)) continue;
          for (const pa of islands[ci]) {
            for (const pb of islands[j]) {
              const d = Math.hypot(pa.boardPt.x - pb.boardPt.x, pa.boardPt.y - pb.boardPt.y);
              if (d < bestDist) {
                bestDist = d;
                bestFrom = pa.boardPt;
                bestTo = pb.boardPt;
                bestIslandIdx = j;
              }
            }
          }
        }
      }

      if (bestIslandIdx !== -1 && bestFrom && bestTo) {
        connected.add(bestIslandIdx);
        ratsnest.push({
          id: `rn:${netId}:${connected.size}`,
          netId,
          netName,
          from: bestFrom,
          to: bestTo,
        });
      } else {
        break;
      }
    }
  }

  const routedStats = { totalPairs, routedPairs };

  return {
    schematic: {
      nets: schBuilt.nets,
      pinToNetId: schBuilt.pinToNetId,
      schWireToNetId,
      boardWireToNetId: {},
      boardTraceToNetId: {},
      junctionToNetId,
      ratsnest,
      routedStats,
      junctions: explicitJunctions,
    },
    perfboard: {
      nets: boardBuilt.nets,
      pinToNetId: boardBuilt.pinToNetId,
      schWireToNetId: {},
      boardWireToNetId,
      boardTraceToNetId,
      junctionToNetId: {},
      ratsnest,
      routedStats,
      junctions: [],
    },
  };
}

/**
 * Generates clean orthogonal schematic wire(s) when a newly drawn perfboard wire
 * connects pins that are not yet connected in the schematic (Live Sync: Deska -> Schéma).
 */
export function buildSyncedSchematicWiresForBoardWire(
  projectWithNewBoardWire: CircuitProject,
  compMap: Map<string, ComponentDefinition>,
  boardWireId: string,
): SchematicWire[] {
  const dual = computeDualNetlists(projectWithNewBoardWire, compMap);
  const targetBoardNetId = dual.perfboard.boardWireToNetId[boardWireId];
  if (!targetBoardNetId) return [];

  const boardNet = dual.perfboard.nets.find((n) => n.id === targetBoardNetId);
  if (!boardNet || boardNet.pins.length < 2) return [];

  // Group pins in this board net by their existing schematic net
  const bySchNet = new Map<string, Array<{ instanceId: string; pinId: string; schPt: Point2D }>>();
  for (const p of boardNet.pins) {
    const inst = projectWithNewBoardWire.components.find((c) => c.instanceId === p.instanceId);
    const def = inst ? compMap.get(inst.defId) : undefined;
    const pinDef = def?.pins.find((pd) => pd.id === p.pinId);
    if (!inst || !def || !pinDef) continue;

    const pKey = `${p.instanceId}:${p.pinId}`;
    const schNetId = dual.schematic.pinToNetId[pKey] ?? pKey;
    const schPt = getSchematicPinWorldPos(inst, def, pinDef);
    const arr = bySchNet.get(schNetId);
    if (arr) arr.push({ instanceId: p.instanceId, pinId: p.pinId, schPt });
    else bySchNet.set(schNetId, [{ instanceId: p.instanceId, pinId: p.pinId, schPt }]);
  }

  const schIslands = Array.from(bySchNet.values());
  if (schIslands.length <= 1) return []; // Already connected in schematic!

  // Connect each schematic island to island[0] with a clean Manhattan orthogonal wire
  const created: SchematicWire[] = [];
  const anchor = schIslands[0][0].schPt;

  for (let i = 1; i < schIslands.length; i++) {
    const target = schIslands[i][0].schPt;
    const midX = Math.round((anchor.x + target.x) / 2);
    const points: Point2D[] =
      anchor.x === target.x || anchor.y === target.y
        ? [anchor, target]
        : [anchor, { x: midX, y: anchor.y }, { x: midX, y: target.y }, target];

    created.push({
      id: `wsync_${boardWireId}_${i}`,
      points,
      sourceBoardWireId: boardWireId,
    });
  }

  return created;
}

/**
 * Finds a free non-overlapping (boardX, boardY) slot on the active JSON prototype board.
 */
export function findFreePerfboardPosition(
  existing: ComponentInstance[],
  compMap: Map<string, ComponentDefinition>,
  newDef: ComponentDefinition,
  boardSpec?: PerfboardBoardSpec,
): Point2D {
  const cols = boardSpec?.cols ?? 30;
  const rows = boardSpec?.rows ?? 30;
  const nw = newDef.perfboardVisual.widthHoles + 2;
  const nh = newDef.perfboardVisual.heightHoles + 2;

  const occupied = (x: number, y: number): boolean => {
    for (const inst of existing) {
      const d = compMap.get(inst.defId);
      if (!d) continue;
      const w =
        inst.boardRotation === 90 || inst.boardRotation === 270
          ? d.perfboardVisual.heightHoles
          : d.perfboardVisual.widthHoles;
      const h =
        inst.boardRotation === 90 || inst.boardRotation === 270
          ? d.perfboardVisual.widthHoles
          : d.perfboardVisual.heightHoles;
      const overlapX = x <= inst.boardX + w + 1 && x + nw - 1 >= inst.boardX - 1;
      const overlapY = y <= inst.boardY + h + 1 && y + nh - 1 >= inst.boardY - 1;
      if (overlapX && overlapY) return true;
    }
    return false;
  };

  const maxY = Math.max(1, rows - 1 - newDef.perfboardVisual.heightHoles);
  const maxX = Math.max(1, cols - 1 - newDef.perfboardVisual.widthHoles);

  for (let y = 2; y <= maxY; y += 2) {
    for (let x = 2; x <= maxX; x += 2) {
      if (!occupied(x, y)) return { x, y };
    }
  }
  return { x: 1, y: 1 };
}
