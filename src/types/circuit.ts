export type LogicLevel = '0' | '1' | 'Z' | 'X';

export type ComponentCategory =
  | 'board'
  | 'inputs'
  | 'outputs'
  | '74hct'
  | 'gal'
  | 'retro_cpu'
  | 'retro_periph'
  | 'mcu_audio'
  | 'modules'
  | 'custom';

export type PinDirection = 'in' | 'out' | 'io' | 'power' | 'gnd' | 'audio';

export type PinSide = 'left' | 'right' | 'top' | 'bottom';

export interface PinDefinition {
  id: string;
  number: number;
  name: string;
  direction: PinDirection;
  /** Offset in schematic grid units (1 unit = 20px) relative to component origin */
  schX: number;
  schY: number;
  side: PinSide;
  /** Offset in 2.54mm perfboard holes relative to component top-left hole */
  holeX: number;
  holeY: number;
}

export type VisualPrimitive =
  | {
      type: 'rect';
      x: number;
      y: number;
      w: number;
      h: number;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
      rx?: number;
    }
  | {
      type: 'circle';
      cx: number;
      cy: number;
      r: number;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
    }
  | {
      type: 'line';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      stroke?: string;
      strokeWidth?: number;
    }
  | {
      type: 'polyline';
      points: string;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
    }
  | {
      type: 'text';
      x: number;
      y: number;
      text: string;
      size?: number;
      fill?: string;
      anchor?: 'start' | 'middle' | 'end';
      weight?: 'normal' | 'bold';
    };

export type InteractiveWidgetKind =
  | 'none'
  | 'toggle'
  | 'button'
  | 'dip4'
  | 'dip8'
  | 'led'
  | 'led_bar_8'
  | 'led_bar_10'
  | 'seven_seg_raw'
  | 'seven_seg_hex'
  | 'clock'
  | 'buzzer'
  | 'ne555_module'
  | 'pam8403_module'
  | 'tm1637_module';

export interface SchematicVisualDef {
  /** Bounding width in schematic grid units (1 unit = 20px) */
  width: number;
  /** Bounding height in schematic grid units (1 unit = 20px) */
  height: number;
  /** Vector primitives in pixel coordinates relative to (0,0) = top-left of body (20px/grid unit) */
  primitives: VisualPrimitive[];
  /** Optional dynamic visual widget rendered directly inside schematic symbol */
  widget?: InteractiveWidgetKind;
  /** Optional accent color (e.g., LED color) */
  accentColor?: string;
}

export interface PerfboardVisualDef {
  /** Width in 2.54mm holes (span of body) */
  widthHoles: number;
  /** Height in 2.54mm holes (span of body) */
  heightHoles: number;
  /** Body style */
  bodyStyle:
    | 'dip'
    | 'led'
    | 'led_bar'
    | 'seven_seg'
    | 'dip_switch'
    | 'tact_switch'
    | 'toggle_switch'
    | 'module_pcb'
    | 'sip_resistor'
    | 'header_pin'
    | 'buzzer';
  bodyColor: string;
  silkLabel: string;
  accentColor?: string;
  /** Orientation of DIP notch */
  notchSide?: 'top' | 'left';
  widget?: InteractiveWidgetKind;
}

export type BehaviorKind = 'script' | 'gal' | 'passive';

export interface ComponentBehaviorDef {
  kind: BehaviorKind;
  /** Default editable configuration (e.g., GAL equations, MCU script, clock Hz, switch state) */
  defaultConfig?: Record<string, unknown>;
  /**
   * JavaScript body evaluated with arguments: (inputs, state, config, ctx) => outputs
   * inputs: Record<string, LogicLevel>
   * state: Record<string, any> (persistent mutable state for flip-flops, counters, MCU, audio chips)
   * config: Record<string, any> (user-editable config)
   * ctx: SimulationScriptContext
   * returns: Record<string, LogicLevel> (pinId -> LogicLevel)
   */
  script?: string;
}

export interface BoardCopperTrace {
  id?: string;
  /** Hole coordinates electrically shorted together by built-in board copper */
  holes: Point2D[];
  railType?: 'signal' | 'vcc' | 'gnd';
  label?: string;
}

export type BoardCopperPattern =
  | {
      kind: 'horizontal_rail';
      y: number;
      xStart: number;
      xEnd: number;
      railType?: 'signal' | 'vcc' | 'gnd';
      label?: string;
    }
  | {
      kind: 'vertical_rail';
      x: number;
      yStart: number;
      yEnd: number;
      railType?: 'signal' | 'vcc' | 'gnd';
      label?: string;
    }
  | {
      kind: 'vertical_strips';
      xStart: number;
      xEnd: number;
      yStart: number;
      yEnd: number;
      stepX?: number;
    }
  | {
      kind: 'horizontal_strips';
      yStart: number;
      yEnd: number;
      xStart: number;
      xEnd: number;
      segmentLength?: number;
      gap?: number;
    };

export interface PerfboardBoardSpec {
  /** Number of columns (X holes) */
  cols: number;
  /** Number of rows (Y holes) */
  rows: number;
  /** Hole pitch in millimeters (standard 2.54 mm) */
  pitchMm: number;
  /** PCB substrate fill color */
  pcbColor: string;
  /** PCB outer border color */
  borderColor: string;
  /** Copper/ENIG/HASL pad color */
  padColor: string;
  /** Silkscreen coordinate & label color */
  silkColor: string;
  /** Drill hole interior color */
  holeColor?: string;
  /** Render 4 corner mounting holes */
  mountingHoles?: boolean;
  /** Row indices rendered as non-drilled trench/gap rows (e.g. breadboard DIP channel) */
  trenchRows?: number[];
  /** Declarative copper strip/rail generators (Veroboard, Breadboard, power buses) */
  copperPatterns?: BoardCopperPattern[];
  /** Explicit hole-to-hole built-in PCB copper traces */
  copperTraces?: BoardCopperTrace[];
}

export interface ComponentDefinition {
  id: string;
  name: string;
  shortName: string;
  category: ComponentCategory;
  package: string;
  designatorPrefix: string;
  description: string;
  builtIn?: boolean;
  pins: PinDefinition[];
  schematicVisual: SchematicVisualDef;
  perfboardVisual: PerfboardVisualDef;
  behavior: ComponentBehaviorDef;
  /** Present when this JSON component defines a prototype board / perfboard / breadboard */
  boardSpec?: PerfboardBoardSpec;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface ComponentInstance {
  instanceId: string;
  defId: string;
  designator: string;
  /** Schematic top-left grid coordinate (1 unit = 20px) */
  schX: number;
  schY: number;
  /** Schematic rotation in degrees: 0, 90, 180, 270 */
  schRotation: 0 | 90 | 180 | 270;
  /** Perfboard top-left hole coordinate (0..29) */
  boardX: number;
  boardY: number;
  /** Perfboard rotation in degrees: 0, 90, 180, 270 */
  boardRotation: 0 | 90 | 180 | 270;
  /** Instance-specific configuration (GAL equations, MCU code, clock freq, switch states) */
  config: Record<string, unknown>;
}

export interface SchematicWire {
  id: string;
  points: Point2D[];
  netName?: string;
  sourceBoardWireId?: string;
}

export interface SchematicJunction {
  id: string;
  x: number;
  y: number;
}

export interface NetLabel {
  id: string;
  name: string;
  x: number;
  y: number;
}

export type WireColorName =
  | 'red'
  | 'black'
  | 'yellow'
  | 'blue'
  | 'green'
  | 'orange'
  | 'purple'
  | 'white'
  | 'cyan'
  | 'gray';

export interface PerfboardWire {
  id: string;
  /** Hole coordinates in 0..29 grid */
  points: Point2D[];
  color: WireColorName;
  layer: 'top' | 'bottom';
}

export interface ScopeProbe {
  channel: number; // 0..3
  label: string;
  color: string;
  /** Target formatted as `${instanceId}:${pinId}` or `net:${netName}` */
  target: string | null;
  enabled: boolean;
  voltsPerDiv: number;
  offsetDiv: number;
}

export interface AnalyzerChannel {
  channel: number; // 0..15
  label: string;
  color: string;
  target: string | null;
  enabled: boolean;
}

export interface CircuitProject {
  id: string;
  name: string;
  description: string;
  author: string;
  updatedAt: string;
  /** ID of the JSON board component (category: 'board') used as the prototype board */
  boardDefId?: string;
  components: ComponentInstance[];
  schematicWires: SchematicWire[];
  /** Explicit user-defined wire junction nodes (crossing wires NEVER auto-connect without a junction) */
  schematicJunctions?: SchematicJunction[];
  netLabels: NetLabel[];
  perfboardWires: PerfboardWire[];
  scopeProbes: ScopeProbe[];
  analyzerChannels: AnalyzerChannel[];
}

export interface NetInfo {
  id: string;
  name: string;
  pins: Array<{ instanceId: string; pinId: string; designator: string; pinName: string }>;
  level: LogicLevel;
  conflict: boolean;
}

export interface RatsnestLine {
  id: string;
  netId: string;
  netName: string;
  from: Point2D;
  to: Point2D;
}

export interface ErcIssue {
  id: string;
  severity: 'error' | 'warning';
  message: string;
  netName?: string;
}

export interface SimulationSample {
  timeMs: number;
  /** Map of `${instanceId}:${pinId}` -> LogicLevel */
  scopeValues: LogicLevel[];
  analyzerValues: LogicLevel[];
}

export interface SoundChipDebugState {
  chipType: 'sn76489' | 'saa1099';
  channels: Array<{
    name: string;
    freqHz: number;
    volume: number; // 0..1
    active: boolean;
  }>;
  lastCommandHex?: string;
}

export interface SimulationSnapshot {
  tick: number;
  simTimeMs: number;
  /** `${instanceId}:${pinId}` -> LogicLevel */
  pinLevels: Record<string, LogicLevel>;
  /** netId -> LogicLevel */
  netLevels: Record<string, LogicLevel>;
  /** `${instanceId}` -> visual/internal state summary for UI rendering */
  instanceStates: Record<string, Record<string, unknown>>;
  /** Audio chip telemetry */
  soundStates: Record<string, SoundChipDebugState>;
  /** Netlist conflicts / ERC */
  ercIssues: ErcIssue[];
}

export interface WireColorSpec {
  id: WireColorName;
  label: string;
  hex: string;
  strokeDark: string;
}

export const PERFBOARD_WIRE_COLORS: WireColorSpec[] = [
  { id: 'red', label: 'Červená (+5V)', hex: '#EF4444', strokeDark: '#991B1B' },
  { id: 'black', label: 'Černá (GND)', hex: '#334155', strokeDark: '#0F172A' },
  { id: 'yellow', label: 'Žlutá (CLK)', hex: '#EAB308', strokeDark: '#854D0E' },
  { id: 'blue', label: 'Modrá (DATA)', hex: '#3B82F6', strokeDark: '#1E40AF' },
  { id: 'green', label: 'Zelená (SIG)', hex: '#22C55E', strokeDark: '#166534' },
  { id: 'orange', label: 'Oranžová', hex: '#F97316', strokeDark: '#9A3412' },
  { id: 'purple', label: 'Fialová', hex: '#A855F7', strokeDark: '#6B21A8' },
  { id: 'cyan', label: 'Azurová', hex: '#06B6D4', strokeDark: '#155E75' },
  { id: 'white', label: 'Bílá', hex: '#E2E8F0', strokeDark: '#64748B' },
  { id: 'gray', label: 'Šedá', hex: '#94A3B8', strokeDark: '#475569' },
];

export const SCOPE_CHANNEL_COLORS = ['#06B6D4', '#F59E0B', '#10B981', '#A855F7'];

export const ANALYZER_CHANNEL_COLORS = [
  '#06B6D4',
  '#38BDF8',
  '#10B981',
  '#34D399',
  '#F59E0B',
  '#FBBF24',
  '#A855F7',
  '#C084FC',
  '#F43F5E',
  '#FB7185',
  '#3B82F6',
  '#60A5FA',
  '#22C55E',
  '#4ADE80',
  '#EAB308',
  '#EC4899',
];
