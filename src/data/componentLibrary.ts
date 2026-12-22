import {
  BoardCopperTrace,
  CircuitProject,
  ComponentDefinition,
  PerfboardBoardSpec,
  PinDefinition,
  Point2D,
  VisualPrimitive,
} from '../types/circuit';
import { RETRO_COMPONENTS } from './retroComponents';

export const DEFAULT_BOARD_DEF_ID = 'board_perf_30x30';

const GRID = 20;

/**
 * Helper to generate standard DIP IC pinout & schematic box JSON cleanly.
 * Note: Every output is a pure serializable ComponentDefinition JSON object.
 */
function makeDipDef(opts: {
  id: string;
  name: string;
  shortName: string;
  category: ComponentDefinition['category'];
  packageName: string;
  designatorPrefix: string;
  description: string;
  holeSpanWidth: number; // 3 for 300mil DIP, 6 for 600mil DIP
  leftPins: Array<{ id: string; num: number; name: string; dir: PinDefinition['direction'] }>;
  rightPins: Array<{ id: string; num: number; name: string; dir: PinDefinition['direction'] }>;
  dipPinOrder: Array<string>; // ordered pin 1..N (CCW around DIP package)
  bodyColor?: string;
  accentColor?: string;
  behavior: ComponentDefinition['behavior'];
}): ComponentDefinition {
  const rows = Math.max(opts.leftPins.length, opts.rightPins.length);
  const schW = 6; // 120px body width
  const schH = Math.max(4, rows + 1);
  const pinCount = opts.dipPinOrder.length;
  const halfPins = pinCount / 2;

  const holeMap = new Map<string, { holeX: number; holeY: number }>();
  opts.dipPinOrder.forEach((pinId, idx) => {
    if (idx < halfPins) {
      // Left column top-to-bottom: pin 1..N/2
      holeMap.set(pinId, { holeX: 0, holeY: idx });
    } else {
      // Right column bottom-to-top: pin N/2+1..N
      const revIdx = pinCount - 1 - idx;
      holeMap.set(pinId, { holeX: opts.holeSpanWidth, holeY: revIdx });
    }
  });

  const pins: PinDefinition[] = [];
  opts.leftPins.forEach((p, idx) => {
    const h = holeMap.get(p.id) ?? { holeX: 0, holeY: idx };
    pins.push({
      id: p.id,
      number: p.num,
      name: p.name,
      direction: p.dir,
      schX: 0,
      schY: idx + 1,
      side: 'left',
      holeX: h.holeX,
      holeY: h.holeY,
    });
  });

  opts.rightPins.forEach((p, idx) => {
    const h = holeMap.get(p.id) ?? { holeX: opts.holeSpanWidth, holeY: idx };
    pins.push({
      id: p.id,
      number: p.num,
      name: p.name,
      direction: p.dir,
      schX: schW,
      schY: idx + 1,
      side: 'right',
      holeX: h.holeX,
      holeY: h.holeY,
    });
  });

  const primitives: VisualPrimitive[] = [
    {
      type: 'rect',
      x: GRID * 0.5,
      y: 4,
      w: (schW - 1) * GRID,
      h: schH * GRID - 8,
      fill: '#111827',
      stroke: opts.accentColor ?? '#38BDF8',
      strokeWidth: 1.5,
      rx: 3,
    },
    {
      type: 'text',
      x: (schW * GRID) / 2,
      y: 18,
      text: opts.shortName,
      size: 11,
      fill: '#F1F5F9',
      anchor: 'middle',
      weight: 'bold',
    },
    {
      type: 'text',
      x: (schW * GRID) / 2,
      y: schH * GRID - 10,
      text: opts.packageName,
      size: 8.5,
      fill: '#64748B',
      anchor: 'middle',
    },
  ];

  return {
    id: opts.id,
    name: opts.name,
    shortName: opts.shortName,
    category: opts.category,
    package: opts.packageName,
    designatorPrefix: opts.designatorPrefix,
    description: opts.description,
    builtIn: true,
    pins,
    schematicVisual: {
      width: schW,
      height: schH,
      primitives,
      accentColor: opts.accentColor,
    },
    perfboardVisual: {
      widthHoles: opts.holeSpanWidth,
      heightHoles: Math.max(1, halfPins - 1),
      bodyStyle: 'dip',
      bodyColor: opts.bodyColor ?? '#1B202C',
      silkLabel: opts.shortName,
      accentColor: opts.accentColor,
      notchSide: 'top',
    },
    behavior: opts.behavior,
  };
}

const DEFAULT_GAL16V8_EQUATIONS = `// GAL16V8 rovnice (operátory: ! = NOT, & = AND, | = OR, ^ = XOR)
// Kombinatorický výstup: IO0 = ...   Registrovaný výstup (D-FF na CLK): IO7.D = ...
IO0 = !I1 & !I2 & !I3
IO1 =  I1 & !I2 & !I3
IO2 = !I1 &  I2 & !I3
IO3 =  I1 &  I2 & !I3
IO4 = I1 ^ I2
IO5 = I3 | I4
IO6 = I1 & I2 & I3
IO7.D = !IO7 ^ I4`;

const DEFAULT_GAL22V10_EQUATIONS = `// GAL22V10 rovnice (vstupy I1..I11, výstupy IO0..IO9)
IO0 = !I1 & !I2
IO1 =  I1 & !I2
IO2 = !I1 &  I2
IO3 =  I1 &  I2
IO4 = I1 ^ I2 ^ I3
IO5 = I3 & I4
IO6 = I5 | I6
IO7 = !I7
IO8.D = !IO8
IO9.D = IO8 ^ IO9`;

const DEFAULT_ATMEGA328_SCRIPT = `// ATmega328P Live Sketch (běží v reálném čase nad piny PORTB/PORTC/PORTD)
// Výchozí program zapisuje chiptune melodii do SN76489AN přes PORTD (D0-D7) a PB0 (/WE)
const melody = [
  0x1FE, 0x1CA, 0x198, 0x16B, 0x143, 0x16B, 0x198, 0x1CA,
  0x1FE, 0x198, 0x143, 0x0FF, 0x11F, 0x143, 0x16B, 0x198
];
const bass = [0x3FC, 0x3FC, 0x330, 0x330, 0x286, 0x286, 0x330, 0x394];

if (state.step === undefined) {
  state.step = 0;
  state.noteIdx = 0;
  state.phase = 0;
  state.dataByte = 0;
  state.we = 1;
}

const pace = Number(config.tempoTicks ?? 18);
state.step++;

// Stavový automat zápisu bajtů pro SN76489AN (latch + data + hlasitost)
const slot = state.step % pace;
const toneVal = melody[state.noteIdx % melody.length];
const bassVal = bass[state.noteIdx % bass.length];

if (slot === 1) {
  // Kanál 0 Latch + 4 LSB tónu
  state.dataByte = 0x80 | (toneVal & 0x0F);
  state.we = 0;
} else if (slot === 2) {
  state.we = 1;
} else if (slot === 3) {
  // Kanál 0 Data (6 MSB tónu)
  state.dataByte = (toneVal >> 4) & 0x3F;
  state.we = 0;
} else if (slot === 4) {
  state.we = 1;
} else if (slot === 5) {
  // Kanál 0 Hlasitost (útlum 2 = nahlas)
  state.dataByte = 0x92;
  state.we = 0;
} else if (slot === 6) {
  state.we = 1;
} else if (slot === 7) {
  // Kanál 1 Bas Latch
  state.dataByte = 0xA0 | (bassVal & 0x0F);
  state.we = 0;
} else if (slot === 8) {
  state.we = 1;
} else if (slot === 9) {
  // Kanál 1 Bas Data
  state.dataByte = (bassVal >> 4) & 0x3F;
  state.we = 0;
} else if (slot === 10) {
  state.we = 1;
} else if (slot === 11) {
  // Kanál 1 Hlasitost (útlum 4)
  state.dataByte = 0xB4;
  state.we = 0;
} else if (slot === 12) {
  state.we = 1;
} else if (slot === pace - 1) {
  state.noteIdx = (state.noteIdx + 1) % melody.length;
  state.we = 1;
} else {
  state.we = 1;
}

const out = {};
for (let b = 0; b < 8; b++) {
  out['PD' + b] = ((state.dataByte >> b) & 1) ? '1' : '0';
}
out.PB0 = state.we ? '1' : '0';
out.PB1 = (state.noteIdx & 1) ? '1' : '0';
out.PB2 = (state.noteIdx & 2) ? '1' : '0';
out.PB3 = (state.noteIdx & 4) ? '1' : '0';
out.PB4 = (state.noteIdx & 8) ? '1' : '0';
out.PB5 = (state.step % 4 < 2) ? '1' : '0';
return out;`;

function makeLedDef(
  id: string,
  name: string,
  shortName: string,
  colorHex: string,
): ComponentDefinition {
  return {
    id,
    name,
    shortName,
    category: 'outputs',
    package: 'LED-5mm',
    designatorPrefix: 'D',
    description: `Jednotlivá indikační LED dioda (${name}). Svítí při logické 1 na anodě A (katoda K na GND nebo nezapojena).`,
    builtIn: true,
    pins: [
      { id: 'A', number: 1, name: 'A', direction: 'in', schX: 0, schY: 1, side: 'left', holeX: 0, holeY: 0 },
      { id: 'K', number: 2, name: 'K', direction: 'in', schX: 3, schY: 1, side: 'right', holeX: 1, holeY: 0 },
    ],
    schematicVisual: {
      width: 3,
      height: 2,
      widget: 'led',
      accentColor: colorHex,
      primitives: [
        { type: 'rect', x: 10, y: 4, w: 40, h: 32, fill: '#0F172A', stroke: '#334155', strokeWidth: 1.2, rx: 4 },
      ],
    },
    perfboardVisual: {
      widthHoles: 1,
      heightHoles: 0,
      bodyStyle: 'led',
      bodyColor: colorHex,
      silkLabel: shortName,
      accentColor: colorHex,
      widget: 'led',
    },
    behavior: {
      kind: 'script',
      script: `const lit = inputs.A === '1' && inputs.K !== '1';
state.lit = lit;
return {};`,
    },
  };
}

export const BUILTIN_COMPONENTS: ComponentDefinition[] = [
  // ===================== PROTOTYPOVÉ DESKY (JSON BOARD COMPONENTS) =====================
  {
    id: 'board_perf_30x30',
    name: 'Prototypová deska 30×30 (FR-4 Zelená)',
    shortName: 'PERF-30×30',
    category: 'board',
    package: 'PCB-30×30',
    designatorPrefix: 'PCB',
    description:
      'Standardní univerzální deska 30×30 pokovených prokovů v rozteči 2,54 mm (76,2 × 76,2 mm). Každý prokov je elektricky izolovaný.',
    builtIn: true,
    pins: [],
    schematicVisual: {
      width: 6,
      height: 4,
      accentColor: '#10B981',
      primitives: [
        { type: 'rect', x: 8, y: 6, w: 104, h: 68, fill: '#0C241A', stroke: '#10B981', strokeWidth: 1.5, rx: 4 },
        { type: 'text', x: 60, y: 34, text: 'PERF 30×30', size: 10, fill: '#86EFAC', anchor: 'middle', weight: 'bold' },
        { type: 'text', x: 60, y: 52, text: '2.54 mm FR-4', size: 8, fill: '#6EE7B7', anchor: 'middle' },
      ],
    },
    perfboardVisual: {
      widthHoles: 30,
      heightHoles: 30,
      bodyStyle: 'module_pcb',
      bodyColor: '#0C241A',
      silkLabel: 'PERF-30×30',
      accentColor: '#1F4B38',
    },
    behavior: { kind: 'passive' },
    boardSpec: {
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
    },
  },
  {
    id: 'board_strip_30x30',
    name: 'Proužková deska Veroboard 30×30 (5-pin)',
    shortName: 'VERO-30×30',
    category: 'board',
    package: 'VERO-30×30',
    designatorPrefix: 'PCB',
    description:
      'Prototypová deska 30×30 s vestavěnými vodivými 5-pinovými měděnými proužky a horními/dolními napájecími sběrnicemi (VCC/GND).',
    builtIn: true,
    pins: [],
    schematicVisual: {
      width: 6,
      height: 4,
      accentColor: '#F59E0B',
      primitives: [
        { type: 'rect', x: 8, y: 6, w: 104, h: 68, fill: '#1E1609', stroke: '#F59E0B', strokeWidth: 1.5, rx: 4 },
        { type: 'text', x: 60, y: 34, text: 'VERO 30×30', size: 10, fill: '#FDE68A', anchor: 'middle', weight: 'bold' },
        { type: 'text', x: 60, y: 52, text: '5-PIN STRIPS', size: 8, fill: '#F59E0B', anchor: 'middle' },
      ],
    },
    perfboardVisual: {
      widthHoles: 30,
      heightHoles: 30,
      bodyStyle: 'module_pcb',
      bodyColor: '#1E1609',
      silkLabel: 'VERO-30×30',
      accentColor: '#B45309',
    },
    behavior: { kind: 'passive' },
    boardSpec: {
      cols: 30,
      rows: 30,
      pitchMm: 2.54,
      pcbColor: '#1C1509',
      borderColor: '#6B4817',
      padColor: '#D99B38',
      silkColor: '#FDE68A',
      holeColor: '#07090E',
      mountingHoles: true,
      trenchRows: [2, 27],
      copperPatterns: [
        { kind: 'horizontal_rail', y: 0, xStart: 0, xEnd: 29, railType: 'vcc', label: '+5V' },
        { kind: 'horizontal_rail', y: 1, xStart: 0, xEnd: 29, railType: 'gnd', label: 'GND' },
        { kind: 'horizontal_strips', yStart: 3, yEnd: 26, xStart: 0, xEnd: 29, segmentLength: 5, gap: 1 },
        { kind: 'horizontal_rail', y: 28, xStart: 0, xEnd: 29, railType: 'gnd', label: 'GND' },
        { kind: 'horizontal_rail', y: 29, xStart: 0, xEnd: 29, railType: 'vcc', label: '+5V' },
      ],
      copperTraces: [],
    },
  },
  {
    id: 'board_breadboard_30x18',
    name: 'Nepájivé pole Breadboard (30 sloupců)',
    shortName: 'BB-30×18',
    category: 'board',
    package: 'BB-400',
    designatorPrefix: 'BB',
    description:
      'Klasické nepájivé kontaktní pole definované v JSON: vodorovné napájecí lišty +/- nahoře i dole, svislé 5-pinové bloky a středová DIP drážka.',
    builtIn: true,
    pins: [],
    schematicVisual: {
      width: 6,
      height: 4,
      accentColor: '#38BDF8',
      primitives: [
        { type: 'rect', x: 8, y: 6, w: 104, h: 68, fill: '#171E2C', stroke: '#38BDF8', strokeWidth: 1.5, rx: 4 },
        { type: 'text', x: 60, y: 34, text: 'BREADBOARD', size: 10, fill: '#E2E8F0', anchor: 'middle', weight: 'bold' },
        { type: 'text', x: 60, y: 52, text: '30 COL · 2.54mm', size: 8, fill: '#7DD3FC', anchor: 'middle' },
      ],
    },
    perfboardVisual: {
      widthHoles: 30,
      heightHoles: 18,
      bodyStyle: 'module_pcb',
      bodyColor: '#161D2B',
      silkLabel: 'BB-30',
      accentColor: '#475569',
    },
    behavior: { kind: 'passive' },
    boardSpec: {
      cols: 30,
      rows: 18,
      pitchMm: 2.54,
      pcbColor: '#141B29',
      borderColor: '#334155',
      padColor: '#94A3B8',
      silkColor: '#94A3B8',
      holeColor: '#05070C',
      mountingHoles: false,
      trenchRows: [2, 8, 9, 15],
      copperPatterns: [
        { kind: 'horizontal_rail', y: 0, xStart: 1, xEnd: 28, railType: 'vcc', label: '+' },
        { kind: 'horizontal_rail', y: 1, xStart: 1, xEnd: 28, railType: 'gnd', label: '−' },
        { kind: 'vertical_strips', xStart: 0, xEnd: 29, yStart: 3, yEnd: 7 },
        { kind: 'vertical_strips', xStart: 0, xEnd: 29, yStart: 10, yEnd: 14 },
        { kind: 'horizontal_rail', y: 16, xStart: 1, xEnd: 28, railType: 'gnd', label: '−' },
        { kind: 'horizontal_rail', y: 17, xStart: 1, xEnd: 28, railType: 'vcc', label: '+' },
      ],
      copperTraces: [],
    },
  },
  {
    id: 'board_perf_20x20_blue',
    name: 'Prototypová deska 20×20 (FR-4 Modrá)',
    shortName: 'PERF-20×20',
    category: 'board',
    package: 'PCB-20×20',
    designatorPrefix: 'PCB',
    description:
      'Kompaktní modrá oboustranná prototypová deska 20×20 prokovů (50,8 × 50,8 mm, rozteč 2,54 mm) s pocínovanými ploškami HASL.',
    builtIn: true,
    pins: [],
    schematicVisual: {
      width: 6,
      height: 4,
      accentColor: '#3B82F6',
      primitives: [
        { type: 'rect', x: 8, y: 6, w: 104, h: 68, fill: '#0A1C38', stroke: '#3B82F6', strokeWidth: 1.5, rx: 4 },
        { type: 'text', x: 60, y: 34, text: 'PERF 20×20', size: 10, fill: '#93C5FD', anchor: 'middle', weight: 'bold' },
        { type: 'text', x: 60, y: 52, text: 'HASL BLUE', size: 8, fill: '#60A5FA', anchor: 'middle' },
      ],
    },
    perfboardVisual: {
      widthHoles: 20,
      heightHoles: 20,
      bodyStyle: 'module_pcb',
      bodyColor: '#0A1C38',
      silkLabel: 'PERF-20×20',
      accentColor: '#1D4ED8',
    },
    behavior: { kind: 'passive' },
    boardSpec: {
      cols: 20,
      rows: 20,
      pitchMm: 2.54,
      pcbColor: '#0A1C38',
      borderColor: '#1E40AF',
      padColor: '#CBD5E1',
      silkColor: '#93C5FD',
      holeColor: '#07090E',
      mountingHoles: true,
      trenchRows: [],
      copperPatterns: [],
      copperTraces: [],
    },
  },
  {
    id: 'board_perf_45x35',
    name: 'Prototypová deska 45×35 (114×89 mm, +5V/GND)',
    shortName: 'PERF-45×35',
    category: 'board',
    package: 'PCB-45×35',
    designatorPrefix: 'PCB',
    description:
      'Středně velká univerzální deska 45×35 prokovů (114,3 × 88,9 mm, rozteč 2,54 mm) s horními a dolními napájecími sběrnicemi +5V / GND. Vhodná pro 8bitové moduly a logické subsystémy.',
    builtIn: true,
    pins: [],
    schematicVisual: {
      width: 6,
      height: 4,
      accentColor: '#10B981',
      primitives: [
        { type: 'rect', x: 8, y: 6, w: 104, h: 68, fill: '#0C241A', stroke: '#10B981', strokeWidth: 1.5, rx: 4 },
        { type: 'text', x: 60, y: 34, text: 'PERF 45×35', size: 10, fill: '#86EFAC', anchor: 'middle', weight: 'bold' },
        { type: 'text', x: 60, y: 52, text: '114×89 mm', size: 8, fill: '#6EE7B7', anchor: 'middle' },
      ],
    },
    perfboardVisual: {
      widthHoles: 45,
      heightHoles: 35,
      bodyStyle: 'module_pcb',
      bodyColor: '#0C241A',
      silkLabel: 'PERF-45×35',
      accentColor: '#1F4B38',
    },
    behavior: { kind: 'passive' },
    boardSpec: {
      cols: 45,
      rows: 35,
      pitchMm: 2.54,
      pcbColor: '#0C241A',
      borderColor: '#1F4B38',
      padColor: '#CFA052',
      silkColor: '#86EFAC',
      holeColor: '#07090E',
      mountingHoles: true,
      trenchRows: [],
      copperPatterns: [
        { kind: 'horizontal_rail', y: 0, xStart: 1, xEnd: 43, railType: 'vcc', label: '+5V' },
        { kind: 'horizontal_rail', y: 1, xStart: 1, xEnd: 43, railType: 'gnd', label: 'GND' },
        { kind: 'horizontal_rail', y: 33, xStart: 1, xEnd: 43, railType: 'gnd', label: 'GND' },
        { kind: 'horizontal_rail', y: 34, xStart: 1, xEnd: 43, railType: 'vcc', label: '+5V' },
      ],
      copperTraces: [],
    },
  },
  {
    id: 'board_eurocard_60x40',
    name: 'Eurocard 160×100 mm (60×40 prokovů, +5V/GND)',
    shortName: 'EURO-60×40',
    category: 'board',
    package: 'EUROCARD',
    designatorPrefix: 'PCB',
    description:
      'Klasická průmyslová Eurokarta 60×40 prokovů (152 × 101 mm, rozteč 2,54 mm) se 3 páry napájecích sběrnic +5V/GND. Pohodlně pojme kompletní 8bitový počítač 65C02 nebo Z80 SBC.',
    builtIn: true,
    pins: [],
    schematicVisual: {
      width: 6,
      height: 4,
      accentColor: '#22C55E',
      primitives: [
        { type: 'rect', x: 8, y: 6, w: 104, h: 68, fill: '#0A2218', stroke: '#22C55E', strokeWidth: 1.5, rx: 4 },
        { type: 'text', x: 60, y: 34, text: 'EURO 60×40', size: 10, fill: '#86EFAC', anchor: 'middle', weight: 'bold' },
        { type: 'text', x: 60, y: 52, text: '160×100 mm', size: 8, fill: '#4ADE80', anchor: 'middle' },
      ],
    },
    perfboardVisual: {
      widthHoles: 60,
      heightHoles: 40,
      bodyStyle: 'module_pcb',
      bodyColor: '#0A2218',
      silkLabel: 'EURO-60×40',
      accentColor: '#15803D',
    },
    behavior: { kind: 'passive' },
    boardSpec: {
      cols: 60,
      rows: 40,
      pitchMm: 2.54,
      pcbColor: '#0A2218',
      borderColor: '#1E5B3E',
      padColor: '#D4A44C',
      silkColor: '#86EFAC',
      holeColor: '#07090E',
      mountingHoles: true,
      trenchRows: [],
      copperPatterns: [
        { kind: 'horizontal_rail', y: 0, xStart: 1, xEnd: 58, railType: 'vcc', label: '+5V' },
        { kind: 'horizontal_rail', y: 1, xStart: 1, xEnd: 58, railType: 'gnd', label: 'GND' },
        { kind: 'horizontal_rail', y: 19, xStart: 1, xEnd: 58, railType: 'vcc', label: '+5V' },
        { kind: 'horizontal_rail', y: 20, xStart: 1, xEnd: 58, railType: 'gnd', label: 'GND' },
        { kind: 'horizontal_rail', y: 38, xStart: 1, xEnd: 58, railType: 'gnd', label: 'GND' },
        { kind: 'horizontal_rail', y: 39, xStart: 1, xEnd: 58, railType: 'vcc', label: '+5V' },
      ],
      copperTraces: [],
    },
  },
  {
    id: 'board_breadboard_63x36',
    name: 'Velké nepájivé pole Breadboard 63×36 (2× 830)',
    shortName: 'BB-63×36',
    category: 'board',
    package: 'BB-1660',
    designatorPrefix: 'BB',
    description:
      'Dvojité laboratorní nepájivé pole (2× 63 sloupců = 1 660 kontaktů, styl Ben Eater) se 4 páry napájecích lišt a dvěma DIP drážkami pro stavbu celých 6502 / Z80 počítačů.',
    builtIn: true,
    pins: [],
    schematicVisual: {
      width: 6,
      height: 4,
      accentColor: '#38BDF8',
      primitives: [
        { type: 'rect', x: 8, y: 6, w: 104, h: 68, fill: '#171E2C', stroke: '#38BDF8', strokeWidth: 1.5, rx: 4 },
        { type: 'text', x: 60, y: 34, text: 'BB 63×36', size: 10, fill: '#E2E8F0', anchor: 'middle', weight: 'bold' },
        { type: 'text', x: 60, y: 52, text: '2× 830 PTS', size: 8, fill: '#7DD3FC', anchor: 'middle' },
      ],
    },
    perfboardVisual: {
      widthHoles: 63,
      heightHoles: 36,
      bodyStyle: 'module_pcb',
      bodyColor: '#161D2B',
      silkLabel: 'BB-63×36',
      accentColor: '#475569',
    },
    behavior: { kind: 'passive' },
    boardSpec: {
      cols: 63,
      rows: 36,
      pitchMm: 2.54,
      pcbColor: '#141B29',
      borderColor: '#334155',
      padColor: '#94A3B8',
      silkColor: '#94A3B8',
      holeColor: '#05070C',
      mountingHoles: false,
      trenchRows: [2, 8, 9, 15, 20, 26, 27, 33],
      copperPatterns: [
        // Horní breadboard 830
        { kind: 'horizontal_rail', y: 0, xStart: 1, xEnd: 61, railType: 'vcc', label: '+' },
        { kind: 'horizontal_rail', y: 1, xStart: 1, xEnd: 61, railType: 'gnd', label: '−' },
        { kind: 'vertical_strips', xStart: 0, xEnd: 62, yStart: 3, yEnd: 7 },
        { kind: 'vertical_strips', xStart: 0, xEnd: 62, yStart: 10, yEnd: 14 },
        { kind: 'horizontal_rail', y: 16, xStart: 1, xEnd: 61, railType: 'gnd', label: '−' },
        { kind: 'horizontal_rail', y: 17, xStart: 1, xEnd: 61, railType: 'vcc', label: '+' },
        // Dolní breadboard 830
        { kind: 'horizontal_rail', y: 18, xStart: 1, xEnd: 61, railType: 'vcc', label: '+' },
        { kind: 'horizontal_rail', y: 19, xStart: 1, xEnd: 61, railType: 'gnd', label: '−' },
        { kind: 'vertical_strips', xStart: 0, xEnd: 62, yStart: 21, yEnd: 25 },
        { kind: 'vertical_strips', xStart: 0, xEnd: 62, yStart: 28, yEnd: 32 },
        { kind: 'horizontal_rail', y: 34, xStart: 1, xEnd: 61, railType: 'gnd', label: '−' },
        { kind: 'horizontal_rail', y: 35, xStart: 1, xEnd: 61, railType: 'vcc', label: '+' },
      ],
      copperTraces: [],
    },
  },
  {
    id: 'board_motherboard_80x50',
    name: 'Retro SBC Motherboard 80×50 (203×127 mm, Černá ENIG)',
    shortName: 'SBC-80×50',
    category: 'board',
    package: 'SBC-80×50',
    designatorPrefix: 'MB',
    description:
      'Velká černá základní deska 80×50 prokovů (203 × 127 mm, 4 000 děr) s pozlacenými ploškami ENIG a napájecími sběrnicemi +5V/GND ve 3 zónách. Ideální pro Z180, Am188 nebo rozšířený 65C02/Z80.',
    builtIn: true,
    pins: [],
    schematicVisual: {
      width: 6,
      height: 4,
      accentColor: '#F59E0B',
      primitives: [
        { type: 'rect', x: 8, y: 6, w: 104, h: 68, fill: '#11131A', stroke: '#F59E0B', strokeWidth: 1.5, rx: 4 },
        { type: 'text', x: 60, y: 34, text: 'SBC 80×50', size: 10, fill: '#FDE68A', anchor: 'middle', weight: 'bold' },
        { type: 'text', x: 60, y: 52, text: '203×127 ENIG', size: 8, fill: '#F59E0B', anchor: 'middle' },
      ],
    },
    perfboardVisual: {
      widthHoles: 80,
      heightHoles: 50,
      bodyStyle: 'module_pcb',
      bodyColor: '#11131A',
      silkLabel: 'SBC-80×50',
      accentColor: '#D97706',
    },
    behavior: { kind: 'passive' },
    boardSpec: {
      cols: 80,
      rows: 50,
      pitchMm: 2.54,
      pcbColor: '#10131B',
      borderColor: '#475569',
      padColor: '#E2B354',
      silkColor: '#E2E8F0',
      holeColor: '#05070B',
      mountingHoles: true,
      trenchRows: [],
      copperPatterns: [
        { kind: 'horizontal_rail', y: 0, xStart: 1, xEnd: 78, railType: 'vcc', label: '+5V' },
        { kind: 'horizontal_rail', y: 1, xStart: 1, xEnd: 78, railType: 'gnd', label: 'GND' },
        { kind: 'horizontal_rail', y: 24, xStart: 1, xEnd: 78, railType: 'vcc', label: '+5V' },
        { kind: 'horizontal_rail', y: 25, xStart: 1, xEnd: 78, railType: 'gnd', label: 'GND' },
        { kind: 'horizontal_rail', y: 48, xStart: 1, xEnd: 78, railType: 'gnd', label: 'GND' },
        { kind: 'horizontal_rail', y: 49, xStart: 1, xEnd: 78, railType: 'vcc', label: '+5V' },
      ],
      copperTraces: [],
    },
  },
  {
    id: 'board_xl_100x65',
    name: 'XL Workstation Backplane 100×65 (254×165 mm, Modrá ENIG)',
    shortName: 'XL-100×65',
    category: 'board',
    package: 'XL-100×65',
    designatorPrefix: 'MB',
    description:
      'Extra velká prototypová deska 100×65 prokovů (254 × 165 mm, 6 500 děr!) v královské modré se zlacením ENIG. Pojme plnohodnotný počítač Motorola MC68000 (DIP-64), paměti, více periferií, zvukové čipy i displeje.',
    builtIn: true,
    pins: [],
    schematicVisual: {
      width: 6,
      height: 4,
      accentColor: '#60A5FA',
      primitives: [
        { type: 'rect', x: 8, y: 6, w: 104, h: 68, fill: '#0A1733', stroke: '#60A5FA', strokeWidth: 1.5, rx: 4 },
        { type: 'text', x: 60, y: 34, text: 'XL 100×65', size: 10, fill: '#BFDBFE', anchor: 'middle', weight: 'bold' },
        { type: 'text', x: 60, y: 52, text: '254×165 mm', size: 8, fill: '#60A5FA', anchor: 'middle' },
      ],
    },
    perfboardVisual: {
      widthHoles: 100,
      heightHoles: 65,
      bodyStyle: 'module_pcb',
      bodyColor: '#0A1733',
      silkLabel: 'XL-100×65',
      accentColor: '#2563EB',
    },
    behavior: { kind: 'passive' },
    boardSpec: {
      cols: 100,
      rows: 65,
      pitchMm: 2.54,
      pcbColor: '#091630',
      borderColor: '#1E40AF',
      padColor: '#E2B354',
      silkColor: '#BFDBFE',
      holeColor: '#050812',
      mountingHoles: true,
      trenchRows: [],
      copperPatterns: [
        { kind: 'horizontal_rail', y: 0, xStart: 1, xEnd: 98, railType: 'vcc', label: '+5V' },
        { kind: 'horizontal_rail', y: 1, xStart: 1, xEnd: 98, railType: 'gnd', label: 'GND' },
        { kind: 'horizontal_rail', y: 31, xStart: 1, xEnd: 98, railType: 'vcc', label: '+5V' },
        { kind: 'horizontal_rail', y: 32, xStart: 1, xEnd: 98, railType: 'gnd', label: 'GND' },
        { kind: 'horizontal_rail', y: 63, xStart: 1, xEnd: 98, railType: 'gnd', label: 'GND' },
        { kind: 'horizontal_rail', y: 64, xStart: 1, xEnd: 98, railType: 'vcc', label: '+5V' },
      ],
      copperTraces: [],
    },
  },

  // ===================== INPUTS / OVLÁDÁNÍ =====================
  {
    id: 'vcc_5v',
    name: 'Napájení VCC +5V',
    shortName: '+5V',
    category: 'inputs',
    package: 'HDR-1',
    designatorPrefix: 'PWR',
    description: 'Zdroj konstantní logické úrovně H (+5V).',
    builtIn: true,
    pins: [
      { id: 'OUT', number: 1, name: 'VCC', direction: 'power', schX: 1, schY: 2, side: 'bottom', holeX: 0, holeY: 0 },
    ],
    schematicVisual: {
      width: 2,
      height: 2,
      primitives: [
        { type: 'line', x1: 20, y1: 14, x2: 20, y2: 34, stroke: '#EF4444', strokeWidth: 2 },
        { type: 'line', x1: 8, y1: 14, x2: 32, y2: 14, stroke: '#EF4444', strokeWidth: 2.5 },
        { type: 'text', x: 20, y: 10, text: '+5V', size: 10, fill: '#FCA5A5', anchor: 'middle', weight: 'bold' },
      ],
    },
    perfboardVisual: {
      widthHoles: 0,
      heightHoles: 0,
      bodyStyle: 'header_pin',
      bodyColor: '#EF4444',
      silkLabel: '+5V',
      accentColor: '#EF4444',
    },
    behavior: {
      kind: 'script',
      script: `return { OUT: '1' };`,
    },
  },
  {
    id: 'gnd_0v',
    name: 'Zem GND 0V',
    shortName: 'GND',
    category: 'inputs',
    package: 'HDR-1',
    designatorPrefix: 'GND',
    description: 'Referenční nulový potenciál logické úrovně L (0V).',
    builtIn: true,
    pins: [
      { id: 'OUT', number: 1, name: 'GND', direction: 'gnd', schX: 1, schY: 0, side: 'top', holeX: 0, holeY: 0 },
    ],
    schematicVisual: {
      width: 2,
      height: 2,
      primitives: [
        { type: 'line', x1: 20, y1: 4, x2: 20, y2: 20, stroke: '#94A3B8', strokeWidth: 2 },
        { type: 'line', x1: 6, y1: 20, x2: 34, y2: 20, stroke: '#94A3B8', strokeWidth: 2 },
        { type: 'line', x1: 11, y1: 25, x2: 29, y2: 25, stroke: '#94A3B8', strokeWidth: 1.8 },
        { type: 'line', x1: 16, y1: 30, x2: 24, y2: 30, stroke: '#94A3B8', strokeWidth: 1.5 },
      ],
    },
    perfboardVisual: {
      widthHoles: 0,
      heightHoles: 0,
      bodyStyle: 'header_pin',
      bodyColor: '#334155',
      silkLabel: 'GND',
      accentColor: '#94A3B8',
    },
    behavior: {
      kind: 'script',
      script: `return { OUT: '0' };`,
    },
  },
  {
    id: 'toggle_switch',
    name: 'Páčkový přepínač (SPDT)',
    shortName: 'SW',
    category: 'inputs',
    package: 'SW-3P',
    designatorPrefix: 'SW',
    description: 'Interaktivní logický přepínač 0 / 1. Kliknutím přímo na schématu nebo desce přepnete výstupní stav.',
    builtIn: true,
    pins: [
      { id: 'OUT', number: 1, name: 'OUT', direction: 'out', schX: 3, schY: 1, side: 'right', holeX: 0, holeY: 0 },
    ],
    schematicVisual: {
      width: 3,
      height: 2,
      widget: 'toggle',
      primitives: [
        { type: 'rect', x: 4, y: 4, w: 46, h: 32, fill: '#111827', stroke: '#475569', strokeWidth: 1.5, rx: 4 },
      ],
    },
    perfboardVisual: {
      widthHoles: 1,
      heightHoles: 1,
      bodyStyle: 'toggle_switch',
      bodyColor: '#1E293B',
      silkLabel: 'SW',
      widget: 'toggle',
    },
    behavior: {
      kind: 'script',
      defaultConfig: { value: false },
      script: `const on = Boolean(config.value);
state.value = on;
return { OUT: on ? '1' : '0' };`,
    },
  },
  {
    id: 'push_button',
    name: 'Momentové tlačítko (TACT)',
    shortName: 'BTN',
    category: 'inputs',
    package: 'TACT-6x6',
    designatorPrefix: 'BTN',
    description: 'Mikrospínač 6×6 mm. Podržením generuje pulz (volitelně Active-High nebo Active-Low pro vstupy /CLR, /RST).',
    builtIn: true,
    pins: [
      { id: 'OUT', number: 1, name: 'OUT', direction: 'out', schX: 3, schY: 1, side: 'right', holeX: 0, holeY: 0 },
      { id: 'OUT_N', number: 2, name: '/OUT', direction: 'out', schX: 3, schY: 2, side: 'right', holeX: 2, holeY: 0 },
    ],
    schematicVisual: {
      width: 3,
      height: 3,
      widget: 'button',
      primitives: [
        { type: 'rect', x: 4, y: 4, w: 46, h: 52, fill: '#111827', stroke: '#475569', strokeWidth: 1.5, rx: 4 },
      ],
    },
    perfboardVisual: {
      widthHoles: 2,
      heightHoles: 2,
      bodyStyle: 'tact_switch',
      bodyColor: '#334155',
      silkLabel: 'BTN',
      widget: 'button',
    },
    behavior: {
      kind: 'script',
      defaultConfig: { pressed: false, activeLow: false },
      script: `const pressed = Boolean(config.pressed);
state.pressed = pressed;
const hi = config.activeLow ? !pressed : pressed;
return { OUT: hi ? '1' : '0', OUT_N: hi ? '0' : '1' };`,
    },
  },
  {
    id: 'dip_sw_4',
    name: 'DIP Switch 4-bit',
    shortName: 'DIP-4',
    category: 'inputs',
    package: 'DIP-8',
    designatorPrefix: 'DSW',
    description: '4polohový DIP přepínač pro zadávání 4bitových hodnot (např. předvolba čítače nebo adresy). Každá páčka je klikatelná.',
    builtIn: true,
    pins: [
      { id: 'Q0', number: 1, name: 'B0', direction: 'out', schX: 4, schY: 1, side: 'right', holeX: 3, holeY: 0 },
      { id: 'Q1', number: 2, name: 'B1', direction: 'out', schX: 4, schY: 2, side: 'right', holeX: 3, holeY: 1 },
      { id: 'Q2', number: 3, name: 'B2', direction: 'out', schX: 4, schY: 3, side: 'right', holeX: 3, holeY: 2 },
      { id: 'Q3', number: 4, name: 'B3', direction: 'out', schX: 4, schY: 4, side: 'right', holeX: 3, holeY: 3 },
    ],
    schematicVisual: {
      width: 4,
      height: 5,
      widget: 'dip4',
      primitives: [
        { type: 'rect', x: 6, y: 4, w: 64, h: 92, fill: '#7F1D1D', stroke: '#EF4444', strokeWidth: 1.5, rx: 4 },
      ],
    },
    perfboardVisual: {
      widthHoles: 3,
      heightHoles: 3,
      bodyStyle: 'dip_switch',
      bodyColor: '#B91C1C',
      silkLabel: 'DIP-4',
      widget: 'dip4',
    },
    behavior: {
      kind: 'script',
      defaultConfig: { bits: [0, 0, 0, 0] },
      script: `const bits = Array.isArray(config.bits) ? config.bits : [0, 0, 0, 0];
state.bits = bits;
return {
  Q0: bits[0] ? '1' : '0',
  Q1: bits[1] ? '1' : '0',
  Q2: bits[2] ? '1' : '0',
  Q3: bits[3] ? '1' : '0',
};`,
    },
  },
  {
    id: 'dip_sw_8',
    name: 'DIP Switch 8-bit',
    shortName: 'DIP-8',
    category: 'inputs',
    package: 'DIP-16',
    designatorPrefix: 'DSW',
    description: '8polohový DIP přepínač pro řízení 8bitové sběrnice, GAL vstupů nebo konfigurace obvodů.',
    builtIn: true,
    pins: Array.from({ length: 8 }, (_, i) => ({
      id: `Q${i}`,
      number: i + 1,
      name: `B${i}`,
      direction: 'out' as const,
      schX: 4,
      schY: i + 1,
      side: 'right' as const,
      holeX: 3,
      holeY: i,
    })),
    schematicVisual: {
      width: 4,
      height: 9,
      widget: 'dip8',
      primitives: [
        { type: 'rect', x: 6, y: 4, w: 64, h: 172, fill: '#7F1D1D', stroke: '#EF4444', strokeWidth: 1.5, rx: 4 },
      ],
    },
    perfboardVisual: {
      widthHoles: 3,
      heightHoles: 7,
      bodyStyle: 'dip_switch',
      bodyColor: '#B91C1C',
      silkLabel: 'DIP-8',
      widget: 'dip8',
    },
    behavior: {
      kind: 'script',
      defaultConfig: { bits: [1, 0, 1, 0, 0, 0, 0, 0] },
      script: `const bits = Array.isArray(config.bits) ? config.bits : [0,0,0,0,0,0,0,0];
state.bits = bits;
const out = {};
for (let i = 0; i < 8; i++) out['Q' + i] = bits[i] ? '1' : '0';
return out;`,
    },
  },
  {
    id: 'clock_gen',
    name: 'Hodinový generátor (CLK)',
    shortName: 'CLK',
    category: 'inputs',
    package: 'OSC-4',
    designatorPrefix: 'CLK',
    description: 'Programovatelný obdélníkový generátor hodinového signálu (CLK a /CLK) s nastavitelnou frekvencí v Hz.',
    builtIn: true,
    pins: [
      { id: 'CLK', number: 1, name: 'CLK', direction: 'out', schX: 4, schY: 1, side: 'right', holeX: 2, holeY: 0 },
      { id: 'CLKN', number: 2, name: '/CLK', direction: 'out', schX: 4, schY: 2, side: 'right', holeX: 2, holeY: 2 },
    ],
    schematicVisual: {
      width: 4,
      height: 3,
      widget: 'clock',
      primitives: [
        { type: 'rect', x: 4, y: 4, w: 66, h: 52, fill: '#0F172A', stroke: '#06B6D4', strokeWidth: 1.5, rx: 4 },
      ],
    },
    perfboardVisual: {
      widthHoles: 2,
      heightHoles: 2,
      bodyStyle: 'module_pcb',
      bodyColor: '#0E2433',
      silkLabel: 'CLK',
      accentColor: '#06B6D4',
      widget: 'clock',
    },
    behavior: {
      kind: 'script',
      defaultConfig: { freqHz: 2, enabled: true },
      script: `const freq = Math.max(0.2, Number(config.freqHz ?? 2));
const enabled = config.enabled !== false;
const periodMs = 1000 / freq;
const high = enabled ? ((ctx.simTimeMs % periodMs) < (periodMs / 2)) : false;
state.high = high;
state.freqHz = freq;
return { CLK: high ? '1' : '0', CLKN: high ? '0' : '1' };`,
    },
  },
  {
    id: 'pullup_8',
    name: 'Odporová síť 8×10kΩ (Pull-Up)',
    shortName: 'RN8',
    category: 'inputs',
    package: 'SIP-9',
    designatorPrefix: 'RN',
    description: 'Odporová síť 8×10 kΩ (SIP-9) s nastavitelným režimem Pull-Up (+5V) nebo Pull-Down (0V) na sběrnici.',
    builtIn: true,
    pins: Array.from({ length: 8 }, (_, i) => ({
      id: `R${i}`,
      number: i + 1,
      name: `R${i}`,
      direction: 'io' as const,
      schX: 3,
      schY: i + 1,
      side: 'right' as const,
      holeX: 0,
      holeY: i,
    })),
    schematicVisual: {
      width: 3,
      height: 9,
      primitives: [
        { type: 'rect', x: 6, y: 4, w: 42, h: 172, fill: '#1E293B', stroke: '#F59E0B', strokeWidth: 1.2, rx: 3 },
        { type: 'text', x: 27, y: 92, text: '8×10k', size: 9, fill: '#FDE68A', anchor: 'middle', weight: 'bold' },
      ],
    },
    perfboardVisual: {
      widthHoles: 0,
      heightHoles: 7,
      bodyStyle: 'sip_resistor',
      bodyColor: '#B45309',
      silkLabel: 'RN8',
      accentColor: '#F59E0B',
    },
    behavior: {
      kind: 'script',
      defaultConfig: { mode: 'pullup' },
      script: `const out = {};
for (let i = 0; i < 8; i++) out['R' + i] = 'Z';
state.mode = config.mode || 'pullup';
return out;`,
    },
  },

  // ===================== OUTPUTS / DISPLEJE =====================
  makeLedDef('led_red', 'LED Červená', 'LED-R', '#EF4444'),
  makeLedDef('led_green', 'LED Zelená', 'LED-G', '#10B981'),
  makeLedDef('led_amber', 'LED Žlutá / Jantarová', 'LED-Y', '#F59E0B'),
  makeLedDef('led_blue', 'LED Modrá', 'LED-B', '#3B82F6'),
  {
    id: 'led_bar_8',
    name: 'LED Bar 8-bit',
    shortName: 'BAR-8',
    category: 'outputs',
    package: 'DIP-16',
    designatorPrefix: 'BAR',
    description: '8segmentový sloupcový LED indikátor pro přehledné zobrazení 8bitové sběrnice nebo výstupů čítačů a GAL.',
    builtIn: true,
    pins: Array.from({ length: 8 }, (_, i) => ({
      id: `D${i}`,
      number: i + 1,
      name: `L${i}`,
      direction: 'in' as const,
      schX: 0,
      schY: i + 1,
      side: 'left' as const,
      holeX: 0,
      holeY: i,
    })),
    schematicVisual: {
      width: 4,
      height: 9,
      widget: 'led_bar_8',
      primitives: [
        { type: 'rect', x: 10, y: 4, w: 66, h: 172, fill: '#0B0F19', stroke: '#334155', strokeWidth: 1.5, rx: 4 },
      ],
    },
    perfboardVisual: {
      widthHoles: 3,
      heightHoles: 7,
      bodyStyle: 'led_bar',
      bodyColor: '#111827',
      silkLabel: 'BAR-8',
      accentColor: '#10B981',
      widget: 'led_bar_8',
    },
    behavior: {
      kind: 'script',
      script: `const segs = [];
for (let i = 0; i < 8; i++) segs.push(inputs['D' + i] === '1');
state.segments = segs;
return {};`,
    },
  },
  {
    id: 'led_bar_10',
    name: 'LED Bar 10-bit (Z/Ž/Č)',
    shortName: 'BAR-10',
    category: 'outputs',
    package: 'DIP-20',
    designatorPrefix: 'BAR',
    description: '10segmentový LED bar (6 zelených, 2 žluté, 2 červené) — ideální pro GAL22V10 nebo 10bitové indikátory.',
    builtIn: true,
    pins: Array.from({ length: 10 }, (_, i) => ({
      id: `D${i}`,
      number: i + 1,
      name: `L${i}`,
      direction: 'in' as const,
      schX: 0,
      schY: i + 1,
      side: 'left' as const,
      holeX: 0,
      holeY: i,
    })),
    schematicVisual: {
      width: 4,
      height: 11,
      widget: 'led_bar_10',
      primitives: [
        { type: 'rect', x: 10, y: 4, w: 66, h: 212, fill: '#0B0F19', stroke: '#334155', strokeWidth: 1.5, rx: 4 },
      ],
    },
    perfboardVisual: {
      widthHoles: 3,
      heightHoles: 9,
      bodyStyle: 'led_bar',
      bodyColor: '#111827',
      silkLabel: 'BAR-10',
      accentColor: '#10B981',
      widget: 'led_bar_10',
    },
    behavior: {
      kind: 'script',
      script: `const segs = [];
for (let i = 0; i < 10; i++) segs.push(inputs['D' + i] === '1');
state.segments = segs;
return {};`,
    },
  },
  {
    id: 'seven_seg_raw',
    name: '7-Segmentový displej (A–G, DP)',
    shortName: '7SEG',
    category: 'outputs',
    package: 'DIP-10',
    designatorPrefix: 'DISP',
    description: 'Klasický sedmisegmentový LED displej se společnou katodou a přímými vstupy pro segmenty A–G a desetinnou tečku DP.',
    builtIn: true,
    pins: [
      { id: 'A', number: 7, name: 'A', direction: 'in', schX: 0, schY: 1, side: 'left', holeX: 0, holeY: 0 },
      { id: 'B', number: 6, name: 'B', direction: 'in', schX: 0, schY: 2, side: 'left', holeX: 0, holeY: 1 },
      { id: 'C', number: 4, name: 'C', direction: 'in', schX: 0, schY: 3, side: 'left', holeX: 0, holeY: 2 },
      { id: 'D', number: 2, name: 'D', direction: 'in', schX: 0, schY: 4, side: 'left', holeX: 0, holeY: 3 },
      { id: 'E', number: 1, name: 'E', direction: 'in', schX: 0, schY: 5, side: 'left', holeX: 0, holeY: 4 },
      { id: 'F', number: 9, name: 'F', direction: 'in', schX: 0, schY: 6, side: 'left', holeX: 4, holeY: 0 },
      { id: 'G', number: 10, name: 'G', direction: 'in', schX: 0, schY: 7, side: 'left', holeX: 4, holeY: 1 },
      { id: 'DP', number: 5, name: 'DP', direction: 'in', schX: 0, schY: 8, side: 'left', holeX: 4, holeY: 4 },
    ],
    schematicVisual: {
      width: 5,
      height: 9,
      widget: 'seven_seg_raw',
      accentColor: '#EF4444',
      primitives: [
        { type: 'rect', x: 10, y: 4, w: 86, h: 172, fill: '#0A0D14', stroke: '#334155', strokeWidth: 1.5, rx: 5 },
      ],
    },
    perfboardVisual: {
      widthHoles: 4,
      heightHoles: 4,
      bodyStyle: 'seven_seg',
      bodyColor: '#0B0F17',
      silkLabel: '7SEG',
      accentColor: '#EF4444',
      widget: 'seven_seg_raw',
    },
    behavior: {
      kind: 'script',
      script: `state.segs = {
  a: inputs.A === '1',
  b: inputs.B === '1',
  c: inputs.C === '1',
  d: inputs.D === '1',
  e: inputs.E === '1',
  f: inputs.F === '1',
  g: inputs.G === '1',
  dp: inputs.DP === '1',
};
return {};`,
    },
  },
  {
    id: 'seven_seg_hex',
    name: '7-Segment HEX displej (4-bit)',
    shortName: 'HEX-7S',
    category: 'outputs',
    package: 'DIP-10',
    designatorPrefix: 'HEX',
    description: 'Sedmisegmentový displej s integrovaným 4bitovým HEX dekodérem (zobrazuje 0–9, A–F přímo ze vstupů D0–D3).',
    builtIn: true,
    pins: [
      { id: 'D0', number: 1, name: 'D0', direction: 'in', schX: 0, schY: 1, side: 'left', holeX: 0, holeY: 0 },
      { id: 'D1', number: 2, name: 'D1', direction: 'in', schX: 0, schY: 2, side: 'left', holeX: 0, holeY: 1 },
      { id: 'D2', number: 3, name: 'D2', direction: 'in', schX: 0, schY: 3, side: 'left', holeX: 0, holeY: 2 },
      { id: 'D3', number: 4, name: 'D3', direction: 'in', schX: 0, schY: 4, side: 'left', holeX: 0, holeY: 3 },
      { id: 'DP', number: 5, name: 'DP', direction: 'in', schX: 0, schY: 5, side: 'left', holeX: 4, holeY: 3 },
    ],
    schematicVisual: {
      width: 5,
      height: 6,
      widget: 'seven_seg_hex',
      accentColor: '#06B6D4',
      primitives: [
        { type: 'rect', x: 10, y: 4, w: 86, h: 112, fill: '#0A0D14', stroke: '#0891B2', strokeWidth: 1.5, rx: 5 },
      ],
    },
    perfboardVisual: {
      widthHoles: 4,
      heightHoles: 4,
      bodyStyle: 'seven_seg',
      bodyColor: '#0B1220',
      silkLabel: 'HEX',
      accentColor: '#06B6D4',
      widget: 'seven_seg_hex',
    },
    behavior: {
      kind: 'script',
      script: `const anyDriven =
  inputs.D0 !== 'Z' || inputs.D1 !== 'Z' || inputs.D2 !== 'Z' || inputs.D3 !== 'Z';
if (!anyDriven) {
  state.value = null;
  state.segs = { dp: inputs.DP === '1' };
  return {};
}
const v =
  (inputs.D0 === '1' ? 1 : 0) |
  (inputs.D1 === '1' ? 2 : 0) |
  (inputs.D2 === '1' ? 4 : 0) |
  (inputs.D3 === '1' ? 8 : 0);
const HEX_MAP = [
  0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07,
  0x7F, 0x6F, 0x77, 0x7C, 0x39, 0x5E, 0x79, 0x71
];
const m = HEX_MAP[v] || 0;
state.value = v;
state.segs = {
  a: Boolean(m & 1),
  b: Boolean(m & 2),
  c: Boolean(m & 4),
  d: Boolean(m & 8),
  e: Boolean(m & 16),
  f: Boolean(m & 32),
  g: Boolean(m & 64),
  dp: inputs.DP === '1',
};
return {};`,
    },
  },
  {
    id: 'piezo_buzzer',
    name: 'Piezo reproduktor / Buzzer',
    shortName: 'SPK',
    category: 'outputs',
    package: 'PIEZO-12',
    designatorPrefix: 'BZ',
    description: 'Aktivní piezo měnič připojený na Web Audio API. Při logické 1 na vstupu IN hraje nastavitelný tón.',
    builtIn: true,
    pins: [
      { id: 'IN', number: 1, name: '+', direction: 'in', schX: 0, schY: 1, side: 'left', holeX: 0, holeY: 0 },
      { id: 'GND', number: 2, name: '-', direction: 'in', schX: 0, schY: 2, side: 'left', holeX: 2, holeY: 0 },
    ],
    schematicVisual: {
      width: 3,
      height: 3,
      widget: 'buzzer',
      primitives: [
        { type: 'rect', x: 8, y: 4, w: 48, h: 52, fill: '#111827', stroke: '#F59E0B', strokeWidth: 1.5, rx: 6 },
      ],
    },
    perfboardVisual: {
      widthHoles: 2,
      heightHoles: 2,
      bodyStyle: 'buzzer',
      bodyColor: '#1E293B',
      silkLabel: 'BZ',
      accentColor: '#F59E0B',
      widget: 'buzzer',
    },
    behavior: {
      kind: 'script',
      defaultConfig: { freqHz: 880 },
      script: `const active = inputs.IN === '1' && inputs.GND !== '1';
state.active = active;
ctx.audio.setBuzzer(ctx.instanceId, active, Number(config.freqHz ?? 880));
return {};`,
    },
  },

  // ===================== 74HCT LOGIKA =====================
  makeDipDef({
    id: '74hct00',
    name: '74HCT00 — 4× 2-vstupové NAND',
    shortName: '74HCT00',
    category: '74hct',
    packageName: 'DIP-14',
    designatorPrefix: 'U',
    description: 'Čtyři nezávislá 2-vstupová hradla NAND řady 74HCT (TTL kompatibilní CMOS).',
    holeSpanWidth: 3,
    leftPins: [
      { id: '1A', num: 1, name: '1A', dir: 'in' },
      { id: '1B', num: 2, name: '1B', dir: 'in' },
      { id: '2A', num: 4, name: '2A', dir: 'in' },
      { id: '2B', num: 5, name: '2B', dir: 'in' },
      { id: '3A', num: 9, name: '3A', dir: 'in' },
      { id: '3B', num: 10, name: '3B', dir: 'in' },
      { id: '4A', num: 12, name: '4A', dir: 'in' },
      { id: '4B', num: 13, name: '4B', dir: 'in' },
    ],
    rightPins: [
      { id: '1Y', num: 3, name: '1Y', dir: 'out' },
      { id: '2Y', num: 6, name: '2Y', dir: 'out' },
      { id: '3Y', num: 8, name: '3Y', dir: 'out' },
      { id: '4Y', num: 11, name: '4Y', dir: 'out' },
      { id: 'VCC', num: 14, name: 'VCC', dir: 'power' },
      { id: 'GND', num: 7, name: 'GND', dir: 'gnd' },
    ],
    dipPinOrder: ['1A', '1B', '1Y', '2A', '2B', '2Y', 'GND', '3Y', '3A', '3B', '4Y', '4A', '4B', 'VCC'],
    behavior: {
      kind: 'script',
      script: `const nand = (a, b) => (a === '1' && b === '1') ? '0' : '1';
return {
  '1Y': nand(inputs['1A'], inputs['1B']),
  '2Y': nand(inputs['2A'], inputs['2B']),
  '3Y': nand(inputs['3A'], inputs['3B']),
  '4Y': nand(inputs['4A'], inputs['4B']),
};`,
    },
  }),
  makeDipDef({
    id: '74hct02',
    name: '74HCT02 — 4× 2-vstupové NOR',
    shortName: '74HCT02',
    category: '74hct',
    packageName: 'DIP-14',
    designatorPrefix: 'U',
    description: 'Čtyři nezávislá 2-vstupová hradla NOR řady 74HCT.',
    holeSpanWidth: 3,
    leftPins: [
      { id: '1A', num: 2, name: '1A', dir: 'in' },
      { id: '1B', num: 3, name: '1B', dir: 'in' },
      { id: '2A', num: 5, name: '2A', dir: 'in' },
      { id: '2B', num: 6, name: '2B', dir: 'in' },
      { id: '3A', num: 8, name: '3A', dir: 'in' },
      { id: '3B', num: 9, name: '3B', dir: 'in' },
      { id: '4A', num: 11, name: '4A', dir: 'in' },
      { id: '4B', num: 12, name: '4B', dir: 'in' },
    ],
    rightPins: [
      { id: '1Y', num: 1, name: '1Y', dir: 'out' },
      { id: '2Y', num: 4, name: '2Y', dir: 'out' },
      { id: '3Y', num: 10, name: '3Y', dir: 'out' },
      { id: '4Y', num: 13, name: '4Y', dir: 'out' },
      { id: 'VCC', num: 14, name: 'VCC', dir: 'power' },
      { id: 'GND', num: 7, name: 'GND', dir: 'gnd' },
    ],
    dipPinOrder: ['1Y', '1A', '1B', '2Y', '2A', '2B', 'GND', '3A', '3B', '3Y', '4A', '4B', '4Y', 'VCC'],
    behavior: {
      kind: 'script',
      script: `const nor = (a, b) => (a === '1' || b === '1') ? '0' : '1';
return {
  '1Y': nor(inputs['1A'], inputs['1B']),
  '2Y': nor(inputs['2A'], inputs['2B']),
  '3Y': nor(inputs['3A'], inputs['3B']),
  '4Y': nor(inputs['4A'], inputs['4B']),
};`,
    },
  }),
  makeDipDef({
    id: '74hct04',
    name: '74HCT04 — 6× Invertor (NOT)',
    shortName: '74HCT04',
    category: '74hct',
    packageName: 'DIP-14',
    designatorPrefix: 'U',
    description: 'Šest nezávislých logických invertorů (NOT) v pouzdru DIP-14.',
    holeSpanWidth: 3,
    leftPins: [
      { id: '1A', num: 1, name: '1A', dir: 'in' },
      { id: '2A', num: 3, name: '2A', dir: 'in' },
      { id: '3A', num: 5, name: '3A', dir: 'in' },
      { id: '4A', num: 9, name: '4A', dir: 'in' },
      { id: '5A', num: 11, name: '5A', dir: 'in' },
      { id: '6A', num: 13, name: '6A', dir: 'in' },
      { id: 'VCC', num: 14, name: 'VCC', dir: 'power' },
    ],
    rightPins: [
      { id: '1Y', num: 2, name: '1Y', dir: 'out' },
      { id: '2Y', num: 4, name: '2Y', dir: 'out' },
      { id: '3Y', num: 6, name: '3Y', dir: 'out' },
      { id: '4Y', num: 8, name: '4Y', dir: 'out' },
      { id: '5Y', num: 10, name: '5Y', dir: 'out' },
      { id: '6Y', num: 12, name: '6Y', dir: 'out' },
      { id: 'GND', num: 7, name: 'GND', dir: 'gnd' },
    ],
    dipPinOrder: ['1A', '1Y', '2A', '2Y', '3A', '3Y', 'GND', '4Y', '4A', '5Y', '5A', '6Y', '6A', 'VCC'],
    behavior: {
      kind: 'script',
      script: `const inv = (a) => (a === '1' ? '0' : '1');
return {
  '1Y': inv(inputs['1A']),
  '2Y': inv(inputs['2A']),
  '3Y': inv(inputs['3A']),
  '4Y': inv(inputs['4A']),
  '5Y': inv(inputs['5A']),
  '6Y': inv(inputs['6A']),
};`,
    },
  }),
  makeDipDef({
    id: '74hct08',
    name: '74HCT08 — 4× 2-vstupové AND',
    shortName: '74HCT08',
    category: '74hct',
    packageName: 'DIP-14',
    designatorPrefix: 'U',
    description: 'Čtyři nezávislá 2-vstupová hradla AND řady 74HCT.',
    holeSpanWidth: 3,
    leftPins: [
      { id: '1A', num: 1, name: '1A', dir: 'in' },
      { id: '1B', num: 2, name: '1B', dir: 'in' },
      { id: '2A', num: 4, name: '2A', dir: 'in' },
      { id: '2B', num: 5, name: '2B', dir: 'in' },
      { id: '3A', num: 9, name: '3A', dir: 'in' },
      { id: '3B', num: 10, name: '3B', dir: 'in' },
      { id: '4A', num: 12, name: '4A', dir: 'in' },
      { id: '4B', num: 13, name: '4B', dir: 'in' },
    ],
    rightPins: [
      { id: '1Y', num: 3, name: '1Y', dir: 'out' },
      { id: '2Y', num: 6, name: '2Y', dir: 'out' },
      { id: '3Y', num: 8, name: '3Y', dir: 'out' },
      { id: '4Y', num: 11, name: '4Y', dir: 'out' },
      { id: 'VCC', num: 14, name: 'VCC', dir: 'power' },
      { id: 'GND', num: 7, name: 'GND', dir: 'gnd' },
    ],
    dipPinOrder: ['1A', '1B', '1Y', '2A', '2B', '2Y', 'GND', '3Y', '3A', '3B', '4Y', '4A', '4B', 'VCC'],
    behavior: {
      kind: 'script',
      script: `const and = (a, b) => (a === '1' && b === '1') ? '1' : '0';
return {
  '1Y': and(inputs['1A'], inputs['1B']),
  '2Y': and(inputs['2A'], inputs['2B']),
  '3Y': and(inputs['3A'], inputs['3B']),
  '4Y': and(inputs['4A'], inputs['4B']),
};`,
    },
  }),
  makeDipDef({
    id: '74hct32',
    name: '74HCT32 — 4× 2-vstupové OR',
    shortName: '74HCT32',
    category: '74hct',
    packageName: 'DIP-14',
    designatorPrefix: 'U',
    description: 'Čtyři nezávislá 2-vstupová hradla OR řady 74HCT.',
    holeSpanWidth: 3,
    leftPins: [
      { id: '1A', num: 1, name: '1A', dir: 'in' },
      { id: '1B', num: 2, name: '1B', dir: 'in' },
      { id: '2A', num: 4, name: '2A', dir: 'in' },
      { id: '2B', num: 5, name: '2B', dir: 'in' },
      { id: '3A', num: 9, name: '3A', dir: 'in' },
      { id: '3B', num: 10, name: '3B', dir: 'in' },
      { id: '4A', num: 12, name: '4A', dir: 'in' },
      { id: '4B', num: 13, name: '4B', dir: 'in' },
    ],
    rightPins: [
      { id: '1Y', num: 3, name: '1Y', dir: 'out' },
      { id: '2Y', num: 6, name: '2Y', dir: 'out' },
      { id: '3Y', num: 8, name: '3Y', dir: 'out' },
      { id: '4Y', num: 11, name: '4Y', dir: 'out' },
      { id: 'VCC', num: 14, name: 'VCC', dir: 'power' },
      { id: 'GND', num: 7, name: 'GND', dir: 'gnd' },
    ],
    dipPinOrder: ['1A', '1B', '1Y', '2A', '2B', '2Y', 'GND', '3Y', '3A', '3B', '4Y', '4A', '4B', 'VCC'],
    behavior: {
      kind: 'script',
      script: `const or = (a, b) => (a === '1' || b === '1') ? '1' : '0';
return {
  '1Y': or(inputs['1A'], inputs['1B']),
  '2Y': or(inputs['2A'], inputs['2B']),
  '3Y': or(inputs['3A'], inputs['3B']),
  '4Y': or(inputs['4A'], inputs['4B']),
};`,
    },
  }),
  makeDipDef({
    id: '74hct86',
    name: '74HCT86 — 4× 2-vstupové XOR',
    shortName: '74HCT86',
    category: '74hct',
    packageName: 'DIP-14',
    designatorPrefix: 'U',
    description: 'Čtyři nezávislá 2-vstupová hradla XOR řady 74HCT.',
    holeSpanWidth: 3,
    leftPins: [
      { id: '1A', num: 1, name: '1A', dir: 'in' },
      { id: '1B', num: 2, name: '1B', dir: 'in' },
      { id: '2A', num: 4, name: '2A', dir: 'in' },
      { id: '2B', num: 5, name: '2B', dir: 'in' },
      { id: '3A', num: 9, name: '3A', dir: 'in' },
      { id: '3B', num: 10, name: '3B', dir: 'in' },
      { id: '4A', num: 12, name: '4A', dir: 'in' },
      { id: '4B', num: 13, name: '4B', dir: 'in' },
    ],
    rightPins: [
      { id: '1Y', num: 3, name: '1Y', dir: 'out' },
      { id: '2Y', num: 6, name: '2Y', dir: 'out' },
      { id: '3Y', num: 8, name: '3Y', dir: 'out' },
      { id: '4Y', num: 11, name: '4Y', dir: 'out' },
      { id: 'VCC', num: 14, name: 'VCC', dir: 'power' },
      { id: 'GND', num: 7, name: 'GND', dir: 'gnd' },
    ],
    dipPinOrder: ['1A', '1B', '1Y', '2A', '2B', '2Y', 'GND', '3Y', '3A', '3B', '4Y', '4A', '4B', 'VCC'],
    behavior: {
      kind: 'script',
      script: `const xor = (a, b) => ((a === '1') !== (b === '1')) ? '1' : '0';
return {
  '1Y': xor(inputs['1A'], inputs['1B']),
  '2Y': xor(inputs['2A'], inputs['2B']),
  '3Y': xor(inputs['3A'], inputs['3B']),
  '4Y': xor(inputs['4A'], inputs['4B']),
};`,
    },
  }),
  makeDipDef({
    id: '74hct74',
    name: '74HCT74 — 2× Klopný obvod D',
    shortName: '74HCT74',
    category: '74hct',
    packageName: 'DIP-14',
    designatorPrefix: 'U',
    description: 'Dvojitý synchronní klopný obvod typu D s náběžnou hranou CLK a asynchronními vstupy /PRE a /CLR.',
    holeSpanWidth: 3,
    leftPins: [
      { id: '1CLR', num: 1, name: '1/CLR', dir: 'in' },
      { id: '1D', num: 2, name: '1D', dir: 'in' },
      { id: '1CLK', num: 3, name: '1CLK', dir: 'in' },
      { id: '1PRE', num: 4, name: '1/PRE', dir: 'in' },
      { id: '2CLR', num: 13, name: '2/CLR', dir: 'in' },
      { id: '2D', num: 12, name: '2D', dir: 'in' },
      { id: '2CLK', num: 11, name: '2CLK', dir: 'in' },
      { id: '2PRE', num: 10, name: '2/PRE', dir: 'in' },
    ],
    rightPins: [
      { id: '1Q', num: 5, name: '1Q', dir: 'out' },
      { id: '1QN', num: 6, name: '1/Q', dir: 'out' },
      { id: '2Q', num: 9, name: '2Q', dir: 'out' },
      { id: '2QN', num: 8, name: '2/Q', dir: 'out' },
      { id: 'VCC', num: 14, name: 'VCC', dir: 'power' },
      { id: 'GND', num: 7, name: 'GND', dir: 'gnd' },
    ],
    dipPinOrder: ['1CLR', '1D', '1CLK', '1PRE', '1Q', '1QN', 'GND', '2QN', '2Q', '2PRE', '2CLK', '2D', '2CLR', 'VCC'],
    behavior: {
      kind: 'script',
      script: `if (state.q1 === undefined) { state.q1 = false; state.q2 = false; state.pClk1 = '0'; state.pClk2 = '0'; }
const evalFF = (clr, pre, d, clk, pClkKey, qKey) => {
  if (clr === '0') { state[qKey] = false; }
  else if (pre === '0') { state[qKey] = true; }
  else if (state[pClkKey] === '0' && clk === '1') { state[qKey] = (d === '1'); }
  state[pClkKey] = clk === '1' ? '1' : '0';
  return state[qKey];
};
const q1 = evalFF(inputs['1CLR'], inputs['1PRE'], inputs['1D'], inputs['1CLK'], 'pClk1', 'q1');
const q2 = evalFF(inputs['2CLR'], inputs['2PRE'], inputs['2D'], inputs['2CLK'], 'pClk2', 'q2');
return {
  '1Q': q1 ? '1' : '0', '1QN': q1 ? '0' : '1',
  '2Q': q2 ? '1' : '0', '2QN': q2 ? '0' : '1',
};`,
    },
  }),
  makeDipDef({
    id: '74hct138',
    name: '74HCT138 — Dekodér 3 na 8',
    shortName: '74HCT138',
    category: '74hct',
    packageName: 'DIP-16',
    designatorPrefix: 'U',
    description: 'Dekodér 3 na 8 s aktivními nízkými výstupy /Y0–/Y7 (volitelně invertovatelné v konfiguraci) a vstupy E1, /E2, /E3.',
    holeSpanWidth: 3,
    leftPins: [
      { id: 'A0', num: 1, name: 'A0', dir: 'in' },
      { id: 'A1', num: 2, name: 'A1', dir: 'in' },
      { id: 'A2', num: 3, name: 'A2', dir: 'in' },
      { id: 'E1', num: 6, name: 'E1', dir: 'in' },
      { id: 'E2', num: 4, name: '/E2', dir: 'in' },
      { id: 'E3', num: 5, name: '/E3', dir: 'in' },
      { id: 'VCC', num: 16, name: 'VCC', dir: 'power' },
      { id: 'GND', num: 8, name: 'GND', dir: 'gnd' },
    ],
    rightPins: [
      { id: 'Y0', num: 15, name: '/Y0', dir: 'out' },
      { id: 'Y1', num: 14, name: '/Y1', dir: 'out' },
      { id: 'Y2', num: 13, name: '/Y2', dir: 'out' },
      { id: 'Y3', num: 12, name: '/Y3', dir: 'out' },
      { id: 'Y4', num: 11, name: '/Y4', dir: 'out' },
      { id: 'Y5', num: 10, name: '/Y5', dir: 'out' },
      { id: 'Y6', num: 9, name: '/Y6', dir: 'out' },
      { id: 'Y7', num: 7, name: '/Y7', dir: 'out' },
    ],
    dipPinOrder: ['A0', 'A1', 'A2', 'E2', 'E3', 'E1', 'Y7', 'GND', 'Y6', 'Y5', 'Y4', 'Y3', 'Y2', 'Y1', 'Y0', 'VCC'],
    behavior: {
      kind: 'script',
      defaultConfig: { activeHighMode: false },
      script: `const en = (inputs.E1 !== '0') && (inputs.E2 !== '1') && (inputs.E3 !== '1');
const sel =
  (inputs.A0 === '1' ? 1 : 0) |
  (inputs.A1 === '1' ? 2 : 0) |
  (inputs.A2 === '1' ? 4 : 0);
const actHi = Boolean(config.activeHighMode);
const out = {};
for (let i = 0; i < 8; i++) {
  const match = en && i === sel;
  out['Y' + i] = actHi ? (match ? '1' : '0') : (match ? '0' : '1');
}
state.selected = en ? sel : -1;
return out;`,
    },
  }),
  makeDipDef({
    id: '74hct161',
    name: '74HCT161 — 4-bit Synchronní čítač',
    shortName: '74HCT161',
    category: '74hct',
    packageName: 'DIP-16',
    designatorPrefix: 'U',
    description: '4bitový synchronní binární čítač (0–15) s paralelním načítáním /LOAD, asynchronním nulováním /CLR a výstupem přenosu RCO.',
    holeSpanWidth: 3,
    leftPins: [
      { id: 'CLK', num: 2, name: 'CLK', dir: 'in' },
      { id: 'CLR', num: 1, name: '/CLR', dir: 'in' },
      { id: 'LOAD', num: 9, name: '/LOAD', dir: 'in' },
      { id: 'ENP', num: 7, name: 'ENP', dir: 'in' },
      { id: 'ENT', num: 10, name: 'ENT', dir: 'in' },
      { id: 'D0', num: 3, name: 'D0', dir: 'in' },
      { id: 'D1', num: 4, name: 'D1', dir: 'in' },
      { id: 'D2', num: 5, name: 'D2', dir: 'in' },
      { id: 'D3', num: 6, name: 'D3', dir: 'in' },
    ],
    rightPins: [
      { id: 'Q0', num: 14, name: 'Q0', dir: 'out' },
      { id: 'Q1', num: 13, name: 'Q1', dir: 'out' },
      { id: 'Q2', num: 12, name: 'Q2', dir: 'out' },
      { id: 'Q3', num: 11, name: 'Q3', dir: 'out' },
      { id: 'RCO', num: 15, name: 'RCO', dir: 'out' },
      { id: 'VCC', num: 16, name: 'VCC', dir: 'power' },
      { id: 'GND', num: 8, name: 'GND', dir: 'gnd' },
    ],
    dipPinOrder: ['CLR', 'CLK', 'D0', 'D1', 'D2', 'D3', 'ENP', 'GND', 'LOAD', 'ENT', 'Q3', 'Q2', 'Q1', 'Q0', 'RCO', 'VCC'],
    behavior: {
      kind: 'script',
      script: `if (state.count === undefined) { state.count = 0; state.prevClk = '0'; }
const clk = inputs.CLK === '1' ? '1' : '0';
const clrLow = inputs.CLR === '0';
const loadLow = inputs.LOAD === '0';
const enp = inputs.ENP !== '0';
const ent = inputs.ENT !== '0';

if (clrLow) {
  state.count = 0;
} else if (state.prevClk === '0' && clk === '1') {
  if (loadLow) {
    state.count =
      (inputs.D0 === '1' ? 1 : 0) |
      (inputs.D1 === '1' ? 2 : 0) |
      (inputs.D2 === '1' ? 4 : 0) |
      (inputs.D3 === '1' ? 8 : 0);
  } else if (enp && ent) {
    state.count = (state.count + 1) & 0x0F;
  }
}
state.prevClk = clk;
const c = state.count;
return {
  Q0: (c & 1) ? '1' : '0',
  Q1: (c & 2) ? '1' : '0',
  Q2: (c & 4) ? '1' : '0',
  Q3: (c & 8) ? '1' : '0',
  RCO: (c === 15 && ent) ? '1' : '0',
};`,
    },
  }),
  makeDipDef({
    id: '74hct595',
    name: '74HCT595 — 8-bit Posuvný registr',
    shortName: '74HCT595',
    category: '74hct',
    packageName: 'DIP-16',
    designatorPrefix: 'U',
    description: '8bitový sériově-paralelní posuvný registr s výstupním záchytným registrem (latch) a třístavovými výstupy QA–QH.',
    holeSpanWidth: 3,
    leftPins: [
      { id: 'SER', num: 14, name: 'SER', dir: 'in' },
      { id: 'SRCLK', num: 11, name: 'SRCLK', dir: 'in' },
      { id: 'RCLK', num: 12, name: 'RCLK', dir: 'in' },
      { id: 'SRCLR', num: 10, name: '/SRCLR', dir: 'in' },
      { id: 'OE', num: 13, name: '/OE', dir: 'in' },
      { id: 'VCC', num: 16, name: 'VCC', dir: 'power' },
      { id: 'GND', num: 8, name: 'GND', dir: 'gnd' },
    ],
    rightPins: [
      { id: 'QA', num: 15, name: 'QA', dir: 'out' },
      { id: 'QB', num: 1, name: 'QB', dir: 'out' },
      { id: 'QC', num: 2, name: 'QC', dir: 'out' },
      { id: 'QD', num: 3, name: 'QD', dir: 'out' },
      { id: 'QE', num: 4, name: 'QE', dir: 'out' },
      { id: 'QF', num: 5, name: 'QF', dir: 'out' },
      { id: 'QG', num: 6, name: 'QG', dir: 'out' },
      { id: 'QH', num: 7, name: 'QH', dir: 'out' },
      { id: 'QHS', num: 9, name: "QH'", dir: 'out' },
    ],
    dipPinOrder: ['QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH', 'GND', 'QHS', 'SRCLR', 'SRCLK', 'RCLK', 'OE', 'SER', 'QA', 'VCC'],
    behavior: {
      kind: 'script',
      script: `if (state.shift === undefined) { state.shift = 0; state.latch = 0; state.pSr = '0'; state.pR = '0'; }
const srClk = inputs.SRCLK === '1' ? '1' : '0';
const rClk = inputs.RCLK === '1' ? '1' : '0';
if (inputs.SRCLR === '0') {
  state.shift = 0;
} else if (state.pSr === '0' && srClk === '1') {
  state.shift = ((state.shift << 1) | (inputs.SER === '1' ? 1 : 0)) & 0xFF;
}
if (state.pR === '0' && rClk === '1') {
  state.latch = state.shift;
}
state.pSr = srClk;
state.pR = rClk;
const hiZ = inputs.OE === '1';
const names = ['QA','QB','QC','QD','QE','QF','QG','QH'];
const out = { QHS: (state.shift & 0x80) ? '1' : '0' };
for (let i = 0; i < 8; i++) {
  out[names[i]] = hiZ ? 'Z' : ((state.latch >> i) & 1 ? '1' : '0');
}
return out;`,
    },
  }),
  makeDipDef({
    id: '74hct245',
    name: '74HCT245 — 8-bit Obousměrný budič sběrnice',
    shortName: '74HCT245',
    category: '74hct',
    packageName: 'DIP-20',
    designatorPrefix: 'U',
    description: '8bitový obousměrný třístavový budič sběrnice (DIR=1: A→B, DIR=0: B→A, /OE=1: Hi-Z).',
    holeSpanWidth: 3,
    leftPins: [
      { id: 'DIR', num: 1, name: 'DIR', dir: 'in' },
      { id: 'OE', num: 19, name: '/OE', dir: 'in' },
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `A${i}`,
        num: i + 2,
        name: `A${i}`,
        dir: 'io' as const,
      })),
    ],
    rightPins: [
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `B${i}`,
        num: 18 - i,
        name: `B${i}`,
        dir: 'io' as const,
      })),
      { id: 'VCC', num: 20, name: 'VCC', dir: 'power' },
      { id: 'GND', num: 10, name: 'GND', dir: 'gnd' },
    ],
    dipPinOrder: [
      'DIR', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'GND',
      'B7', 'B6', 'B5', 'B4', 'B3', 'B2', 'B1', 'B0', 'OE', 'VCC',
    ],
    behavior: {
      kind: 'script',
      script: `const out = {};
const oeDisabled = inputs.OE === '1';
const aToB = inputs.DIR !== '0';
for (let i = 0; i < 8; i++) {
  if (oeDisabled) {
    out['A' + i] = 'Z';
    out['B' + i] = 'Z';
  } else if (aToB) {
    out['A' + i] = 'Z';
    out['B' + i] = inputs['A' + i] === '1' ? '1' : '0';
  } else {
    out['B' + i] = 'Z';
    out['A' + i] = inputs['B' + i] === '1' ? '1' : '0';
  }
}
return out;`,
    },
  }),

  // ===================== GAL PLD =====================
  makeDipDef({
    id: 'gal16v8',
    name: 'GAL16V8 — Programovatelná logika PLD',
    shortName: 'GAL16V8',
    category: 'gal',
    packageName: 'DIP-20',
    designatorPrefix: 'GAL',
    description: 'Lattice GAL16V8 (20-pin PLD). Podporuje Booleovy rovnice pro kombinatorické i registrované výstupy (IO0–IO7), CLK a /OE.',
    holeSpanWidth: 3,
    accentColor: '#F59E0B',
    leftPins: [
      { id: 'CLK', num: 1, name: 'CLK/I0', dir: 'in' },
      { id: 'I1', num: 2, name: 'I1', dir: 'in' },
      { id: 'I2', num: 3, name: 'I2', dir: 'in' },
      { id: 'I3', num: 4, name: 'I3', dir: 'in' },
      { id: 'I4', num: 5, name: 'I4', dir: 'in' },
      { id: 'I5', num: 6, name: 'I5', dir: 'in' },
      { id: 'I6', num: 7, name: 'I6', dir: 'in' },
      { id: 'I7', num: 8, name: 'I7', dir: 'in' },
      { id: 'I8', num: 9, name: 'I8', dir: 'in' },
      { id: 'OE', num: 11, name: '/OE/I9', dir: 'in' },
    ],
    rightPins: [
      { id: 'IO0', num: 12, name: 'IO0', dir: 'io' },
      { id: 'IO1', num: 13, name: 'IO1', dir: 'io' },
      { id: 'IO2', num: 14, name: 'IO2', dir: 'io' },
      { id: 'IO3', num: 15, name: 'IO3', dir: 'io' },
      { id: 'IO4', num: 16, name: 'IO4', dir: 'io' },
      { id: 'IO5', num: 17, name: 'IO5', dir: 'io' },
      { id: 'IO6', num: 18, name: 'IO6', dir: 'io' },
      { id: 'IO7', num: 19, name: 'IO7', dir: 'io' },
      { id: 'VCC', num: 20, name: 'VCC', dir: 'power' },
      { id: 'GND', num: 10, name: 'GND', dir: 'gnd' },
    ],
    dipPinOrder: [
      'CLK', 'I1', 'I2', 'I3', 'I4', 'I5', 'I6', 'I7', 'I8', 'GND',
      'OE', 'IO0', 'IO1', 'IO2', 'IO3', 'IO4', 'IO5', 'IO6', 'IO7', 'VCC',
    ],
    behavior: {
      kind: 'gal',
      defaultConfig: {
        device: 'GAL16V8',
        equations: DEFAULT_GAL16V8_EQUATIONS,
      },
    },
  }),
  makeDipDef({
    id: 'gal22v10',
    name: 'GAL22V10 — Rozšířená PLD 10 OLMC',
    shortName: 'GAL22V10',
    category: 'gal',
    packageName: 'DIP-24',
    designatorPrefix: 'GAL',
    description: 'Lattice GAL22V10 (24-pin 300mil PLD) s 12 vstupy a 10 programovatelnými makrobuňkami OLMC (IO0–IO9).',
    holeSpanWidth: 3,
    accentColor: '#F59E0B',
    leftPins: [
      { id: 'CLK', num: 1, name: 'CLK/I0', dir: 'in' },
      { id: 'I1', num: 2, name: 'I1', dir: 'in' },
      { id: 'I2', num: 3, name: 'I2', dir: 'in' },
      { id: 'I3', num: 4, name: 'I3', dir: 'in' },
      { id: 'I4', num: 5, name: 'I4', dir: 'in' },
      { id: 'I5', num: 6, name: 'I5', dir: 'in' },
      { id: 'I6', num: 7, name: 'I6', dir: 'in' },
      { id: 'I7', num: 8, name: 'I7', dir: 'in' },
      { id: 'I8', num: 9, name: 'I8', dir: 'in' },
      { id: 'I9', num: 10, name: 'I9', dir: 'in' },
      { id: 'I10', num: 11, name: 'I10', dir: 'in' },
      { id: 'I11', num: 13, name: 'I11', dir: 'in' },
    ],
    rightPins: [
      { id: 'IO0', num: 14, name: 'IO0', dir: 'io' },
      { id: 'IO1', num: 15, name: 'IO1', dir: 'io' },
      { id: 'IO2', num: 16, name: 'IO2', dir: 'io' },
      { id: 'IO3', num: 17, name: 'IO3', dir: 'io' },
      { id: 'IO4', num: 18, name: 'IO4', dir: 'io' },
      { id: 'IO5', num: 19, name: 'IO5', dir: 'io' },
      { id: 'IO6', num: 20, name: 'IO6', dir: 'io' },
      { id: 'IO7', num: 21, name: 'IO7', dir: 'io' },
      { id: 'IO8', num: 22, name: 'IO8', dir: 'io' },
      { id: 'IO9', num: 23, name: 'IO9', dir: 'io' },
      { id: 'VCC', num: 24, name: 'VCC', dir: 'power' },
      { id: 'GND', num: 12, name: 'GND', dir: 'gnd' },
    ],
    dipPinOrder: [
      'CLK', 'I1', 'I2', 'I3', 'I4', 'I5', 'I6', 'I7', 'I8', 'I9', 'I10', 'GND',
      'I11', 'IO0', 'IO1', 'IO2', 'IO3', 'IO4', 'IO5', 'IO6', 'IO7', 'IO8', 'IO9', 'VCC',
    ],
    behavior: {
      kind: 'gal',
      defaultConfig: {
        device: 'GAL22V10',
        equations: DEFAULT_GAL22V10_EQUATIONS,
      },
    },
  }),

  // ===================== MCU & ZVUKOVÉ ČIPY =====================
  makeDipDef({
    id: 'atmega328p',
    name: 'ATmega328P — 8-bit AVR Mikrokontrolér',
    shortName: 'ATmega328',
    category: 'mcu_audio',
    packageName: 'DIP-28',
    designatorPrefix: 'MCU',
    description: '8bitový mikrokontrolér ATmega328P s real-time programovatelným JS/Arduino skriptem ovládajícím porty PB0–PB5, PC0–PC5 a PD0–PD7.',
    holeSpanWidth: 3,
    accentColor: '#A855F7',
    leftPins: [
      { id: 'RST', num: 1, name: '/RST', dir: 'in' },
      { id: 'PD0', num: 2, name: 'PD0', dir: 'io' },
      { id: 'PD1', num: 3, name: 'PD1', dir: 'io' },
      { id: 'PD2', num: 4, name: 'PD2', dir: 'io' },
      { id: 'PD3', num: 5, name: 'PD3', dir: 'io' },
      { id: 'PD4', num: 6, name: 'PD4', dir: 'io' },
      { id: 'PD5', num: 11, name: 'PD5', dir: 'io' },
      { id: 'PD6', num: 12, name: 'PD6', dir: 'io' },
      { id: 'PD7', num: 13, name: 'PD7', dir: 'io' },
      { id: 'VCC', num: 7, name: 'VCC', dir: 'power' },
      { id: 'GND', num: 8, name: 'GND', dir: 'gnd' },
    ],
    rightPins: [
      { id: 'PB0', num: 14, name: 'PB0', dir: 'io' },
      { id: 'PB1', num: 15, name: 'PB1', dir: 'io' },
      { id: 'PB2', num: 16, name: 'PB2', dir: 'io' },
      { id: 'PB3', num: 17, name: 'PB3', dir: 'io' },
      { id: 'PB4', num: 18, name: 'PB4', dir: 'io' },
      { id: 'PB5', num: 19, name: 'PB5', dir: 'io' },
      { id: 'PC0', num: 23, name: 'PC0', dir: 'io' },
      { id: 'PC1', num: 24, name: 'PC1', dir: 'io' },
      { id: 'PC2', num: 25, name: 'PC2', dir: 'io' },
      { id: 'PC3', num: 26, name: 'PC3', dir: 'io' },
      { id: 'PC4', num: 27, name: 'PC4', dir: 'io' },
      { id: 'PC5', num: 28, name: 'PC5', dir: 'io' },
    ],
    dipPinOrder: [
      'RST', 'PD0', 'PD1', 'PD2', 'PD3', 'PD4', 'VCC', 'GND', 'PB6_NC', 'PB7_NC', 'PD5', 'PD6', 'PD7', 'PB0',
      'PB1', 'PB2', 'PB3', 'PB4', 'PB5', 'AVCC_NC', 'AREF_NC', 'GND2_NC', 'PC0', 'PC1', 'PC2', 'PC3', 'PC4', 'PC5',
    ],
    behavior: {
      kind: 'script',
      defaultConfig: {
        tempoTicks: 16,
        userScript: DEFAULT_ATMEGA328_SCRIPT,
      },
      script: `if (inputs.RST === '0') {
  state.step = 0;
  state.noteIdx = 0;
  return { PB0: '1' };
}
return ctx.runUserScript(config.userScript || '', inputs, state, config);`,
    },
  }),
  makeDipDef({
    id: 'sn76489an',
    name: 'SN76489AN — PSG Zvukový syntezátor',
    shortName: 'SN76489AN',
    category: 'mcu_audio',
    packageName: 'DIP-16',
    designatorPrefix: 'SND',
    description: 'Texas Instruments SN76489AN: 3 kanály obdélníkových tónů + 1 kanál LFSR šumu, řízeno po 8bitové sběrnici D0–D7 a /WE s přímým Web Audio výstupem.',
    holeSpanWidth: 3,
    accentColor: '#10B981',
    leftPins: [
      { id: 'D0', num: 10, name: 'D0', dir: 'in' },
      { id: 'D1', num: 11, name: 'D1', dir: 'in' },
      { id: 'D2', num: 12, name: 'D2', dir: 'in' },
      { id: 'D3', num: 13, name: 'D3', dir: 'in' },
      { id: 'D4', num: 15, name: 'D4', dir: 'in' },
      { id: 'D5', num: 1, name: 'D5', dir: 'in' },
      { id: 'D6', num: 2, name: 'D6', dir: 'in' },
      { id: 'D7', num: 3, name: 'D7', dir: 'in' },
    ],
    rightPins: [
      { id: 'WE', num: 5, name: '/WE', dir: 'in' },
      { id: 'CE', num: 6, name: '/CE', dir: 'in' },
      { id: 'CLK', num: 14, name: 'CLK', dir: 'in' },
      { id: 'READY', num: 4, name: 'READY', dir: 'out' },
      { id: 'AUDIO', num: 7, name: 'AUDIO', dir: 'audio' },
      { id: 'VCC', num: 16, name: 'VCC', dir: 'power' },
      { id: 'GND', num: 8, name: 'GND', dir: 'gnd' },
    ],
    dipPinOrder: ['D5', 'D6', 'D7', 'READY', 'WE', 'CE', 'AUDIO', 'GND', 'NC9', 'D0', 'D1', 'D2', 'D3', 'CLK', 'D4', 'VCC'],
    behavior: {
      kind: 'script',
      defaultConfig: { clockMhz: 3.579545 },
      script: `if (!state.init) {
  state.init = true;
  state.prevWe = '1';
  state.latchCh = 0;
  state.latchType = 0; // 0 = tone, 1 = vol
  state.tones = [0x1FE, 0x280, 0x320, 0];
  state.vols = [15, 15, 15, 15]; // 15 = silent, 0 = max
  state.lastCmd = '--';
}
const we = inputs.WE === '0' ? '0' : '1';
const ceActive = inputs.CE !== '1';
if (ceActive && state.prevWe === '1' && we === '0') {
  const b =
    (inputs.D0 === '1' ? 1 : 0) |
    (inputs.D1 === '1' ? 2 : 0) |
    (inputs.D2 === '1' ? 4 : 0) |
    (inputs.D3 === '1' ? 8 : 0) |
    (inputs.D4 === '1' ? 16 : 0) |
    (inputs.D5 === '1' ? 32 : 0) |
    (inputs.D6 === '1' ? 64 : 0) |
    (inputs.D7 === '1' ? 128 : 0);
  state.lastCmd = '0x' + b.toString(16).toUpperCase().padStart(2, '0');
  if (b & 0x80) {
    state.latchCh = (b >> 5) & 0x03;
    state.latchType = (b >> 4) & 0x01;
    const data4 = b & 0x0F;
    if (state.latchType === 1) {
      state.vols[state.latchCh] = data4;
    } else if (state.latchCh === 3) {
      state.tones[3] = data4;
    } else {
      state.tones[state.latchCh] = (state.tones[state.latchCh] & 0x3F0) | data4;
    }
  } else {
    const data6 = b & 0x3F;
    if (state.latchType === 1) {
      state.vols[state.latchCh] = b & 0x0F;
    } else if (state.latchCh === 3) {
      state.tones[3] = b & 0x0F;
    } else {
      state.tones[state.latchCh] = (state.tones[state.latchCh] & 0x00F) | (data6 << 4);
    }
  }
}
state.prevWe = we;
const clkHz = Number(config.clockMhz ?? 3.579545) * 1000000;
const channels = [0, 1, 2, 3].map((ch) => {
  const att = state.vols[ch];
  const vol = att >= 15 ? 0 : Math.pow(10, (-2 * att) / 20);
  const reg = Math.max(1, state.tones[ch]);
  const freq = ch === 3 ? (clkHz / (512 * ((reg & 3) + 1))) : (clkHz / (32 * reg));
  return {
    name: ch === 3 ? 'NOISE' : 'TONE ' + ch,
    freqHz: Math.min(14000, Math.max(40, Math.round(freq))),
    volume: vol,
    active: vol > 0.01,
  };
});
ctx.audio.updateSn76489(ctx.instanceId, channels, state.lastCmd);
const anyActive = channels.some((c) => c.active);
const audioToggle = anyActive && ((Math.floor(ctx.simTimeMs / 4) % 2) === 0);
return { READY: '1', AUDIO: audioToggle ? '1' : '0' };`,
    },
  }),
  makeDipDef({
    id: 'saa1099',
    name: 'SAA1099 — 6-kanálový Stereo Zvukový Čip',
    shortName: 'SAA1099',
    category: 'mcu_audio',
    packageName: 'DIP-18',
    designatorPrefix: 'SND',
    description: 'Philips SAA1099: 6 generátorů tónů v 8 oktávách + stereo amplituda a šum, adresování přes A0, /WR, /CS a sběrnici D0–D7 s Web Audio syntézou.',
    holeSpanWidth: 3,
    accentColor: '#10B981',
    leftPins: [
      { id: 'D0', num: 9, name: 'D0', dir: 'in' },
      { id: 'D1', num: 10, name: 'D1', dir: 'in' },
      { id: 'D2', num: 11, name: 'D2', dir: 'in' },
      { id: 'D3', num: 12, name: 'D3', dir: 'in' },
      { id: 'D4', num: 13, name: 'D4', dir: 'in' },
      { id: 'D5', num: 14, name: 'D5', dir: 'in' },
      { id: 'D6', num: 15, name: 'D6', dir: 'in' },
      { id: 'D7', num: 16, name: 'D7', dir: 'in' },
    ],
    rightPins: [
      { id: 'A0', num: 7, name: 'A0', dir: 'in' },
      { id: 'WR', num: 6, name: '/WR', dir: 'in' },
      { id: 'CS', num: 5, name: '/CS', dir: 'in' },
      { id: 'CLK', num: 8, name: 'CLK', dir: 'in' },
      { id: 'OUTL', num: 2, name: 'OUTL', dir: 'audio' },
      { id: 'OUTR', num: 3, name: 'OUTR', dir: 'audio' },
      { id: 'VCC', num: 18, name: 'VCC', dir: 'power' },
      { id: 'GND', num: 1, name: 'GND', dir: 'gnd' },
    ],
    dipPinOrder: ['GND', 'OUTL', 'OUTR', 'NC4', 'CS', 'WR', 'A0', 'CLK', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'DTACK', 'VCC'],
    behavior: {
      kind: 'script',
      defaultConfig: { clockMhz: 8 },
      script: `if (!state.init) {
  state.init = true;
  state.prevWr = '1';
  state.addr = 0;
  state.regs = new Array(32).fill(0);
  state.lastCmd = '--';
}
const wr = inputs.WR === '0' ? '0' : '1';
const csActive = inputs.CS !== '1';
if (csActive && state.prevWr === '1' && wr === '0') {
  const b =
    (inputs.D0 === '1' ? 1 : 0) |
    (inputs.D1 === '1' ? 2 : 0) |
    (inputs.D2 === '1' ? 4 : 0) |
    (inputs.D3 === '1' ? 8 : 0) |
    (inputs.D4 === '1' ? 16 : 0) |
    (inputs.D5 === '1' ? 32 : 0) |
    (inputs.D6 === '1' ? 64 : 0) |
    (inputs.D7 === '1' ? 128 : 0);
  if (inputs.A0 === '1') {
    state.addr = b & 0x1F;
    state.lastCmd = 'ADDR 0x' + state.addr.toString(16).toUpperCase().padStart(2, '0');
  } else {
    state.regs[state.addr] = b;
    state.lastCmd = 'R' + state.addr.toString(16).toUpperCase().padStart(2, '0') + '=0x' + b.toString(16).toUpperCase().padStart(2, '0');
  }
}
state.prevWr = wr;
const soundEn = Boolean(state.regs[0x1C] & 1);
const freqEn = state.regs[0x14];
const channels = [0, 1, 2, 3, 4, 5].map((ch) => {
  const ampReg = state.regs[ch];
  const ampL = ampReg & 0x0F;
  const ampR = (ampReg >> 4) & 0x0F;
  const vol = soundEn && ((freqEn >> ch) & 1) ? Math.max(ampL, ampR) / 15 : 0;
  const octReg = state.regs[0x10 + Math.floor(ch / 2)];
  const oct = (ch % 2 === 0) ? (octReg & 0x07) : ((octReg >> 4) & 0x07);
  const fByte = state.regs[0x08 + ch];
  const freq = (15625 * Math.pow(2, oct - 3)) / (511 - fByte);
  return {
    name: 'CH ' + ch,
    freqHz: Math.min(14000, Math.max(35, Math.round(freq))),
    volume: vol,
    active: vol > 0.02,
  };
});
ctx.audio.updateSaa1099(ctx.instanceId, channels, state.lastCmd);
const act = channels.some((c) => c.active);
const sig = act && ((Math.floor(ctx.simTimeMs / 4) % 2) === 0) ? '1' : '0';
return { OUTL: sig, OUTR: sig };`,
    },
  }),

  // ===================== ČÍNSKÉ BREAKOUT MODULY =====================
  {
    id: 'mod_ne555',
    name: 'NE555 Modul generátoru impulsů',
    shortName: 'NE555-MOD',
    category: 'modules',
    package: 'MOD-3P',
    designatorPrefix: 'MOD',
    description: 'Běžný modrý čínský modul s časovačem NE555 a dvěma trimry (frekvence a střída). Ideální jako nastavitelný zdroj hodin.',
    builtIn: true,
    pins: [
      { id: 'VCC', number: 1, name: 'VCC', direction: 'power', schX: 0, schY: 1, side: 'left', holeX: 0, holeY: 0 },
      { id: 'GND', number: 2, name: 'GND', direction: 'gnd', schX: 0, schY: 2, side: 'left', holeX: 0, holeY: 1 },
      { id: 'OUT', number: 3, name: 'OUT', direction: 'out', schX: 5, schY: 1, side: 'right', holeX: 4, holeY: 1 },
    ],
    schematicVisual: {
      width: 5,
      height: 3,
      widget: 'ne555_module',
      accentColor: '#3B82F6',
      primitives: [
        { type: 'rect', x: 8, y: 4, w: 84, h: 52, fill: '#0F2544', stroke: '#3B82F6', strokeWidth: 1.5, rx: 4 },
      ],
    },
    perfboardVisual: {
      widthHoles: 4,
      heightHoles: 2,
      bodyStyle: 'module_pcb',
      bodyColor: '#1D4ED8',
      silkLabel: 'NE555',
      accentColor: '#60A5FA',
      widget: 'ne555_module',
    },
    behavior: {
      kind: 'script',
      defaultConfig: { freqHz: 4, dutyCycle: 50 },
      script: `const freq = Math.max(0.2, Number(config.freqHz ?? 4));
const duty = Math.min(95, Math.max(5, Number(config.dutyCycle ?? 50))) / 100;
const period = 1000 / freq;
const outHi = (ctx.simTimeMs % period) < (period * duty);
state.outHi = outHi;
state.freqHz = freq;
return { OUT: outHi ? '1' : '0' };`,
    },
  },
  {
    id: 'mod_pam8403',
    name: 'PAM8403 Audio Zesilovač Modul',
    shortName: 'PAM8403',
    category: 'modules',
    package: 'MOD-4P',
    designatorPrefix: 'AMP',
    description: 'Populární červený čínský modul 2×3W audio zesilovače třídy D (PAM8403) s indikací signálu pro SN76489AN / SAA1099.',
    builtIn: true,
    pins: [
      { id: 'INL', number: 1, name: 'L-IN', direction: 'in', schX: 0, schY: 1, side: 'left', holeX: 0, holeY: 0 },
      { id: 'INR', number: 2, name: 'R-IN', direction: 'in', schX: 0, schY: 2, side: 'left', holeX: 0, holeY: 1 },
      { id: 'VCC', number: 3, name: '+5V', direction: 'power', schX: 0, schY: 3, side: 'left', holeX: 0, holeY: 2 },
      { id: 'GND', number: 4, name: 'GND', direction: 'gnd', schX: 0, schY: 4, side: 'left', holeX: 0, holeY: 3 },
    ],
    schematicVisual: {
      width: 5,
      height: 5,
      widget: 'pam8403_module',
      accentColor: '#EF4444',
      primitives: [
        { type: 'rect', x: 8, y: 4, w: 84, h: 92, fill: '#3B0F18', stroke: '#EF4444', strokeWidth: 1.5, rx: 4 },
      ],
    },
    perfboardVisual: {
      widthHoles: 4,
      heightHoles: 3,
      bodyStyle: 'module_pcb',
      bodyColor: '#991B1B',
      silkLabel: 'PAM8403',
      accentColor: '#FCA5A5',
      widget: 'pam8403_module',
    },
    behavior: {
      kind: 'script',
      script: `state.signalL = inputs.INL === '1';
state.signalR = inputs.INR === '1';
return {};`,
    },
  },
  {
    id: 'mod_tm1637',
    name: 'TM1637 4-místný Displej Modul',
    shortName: 'TM1637',
    category: 'modules',
    package: 'MOD-4D',
    designatorPrefix: 'MOD',
    description: 'Čínský 4místný LED modul s rozhraním CLK/DIO a doplňkovým 4bitovým náhledem čítače (zobrazuje impulsy na CLK).',
    builtIn: true,
    pins: [
      { id: 'CLK', number: 1, name: 'CLK', direction: 'in', schX: 0, schY: 1, side: 'left', holeX: 0, holeY: 0 },
      { id: 'DIO', number: 2, name: 'DIO', direction: 'io', schX: 0, schY: 2, side: 'left', holeX: 0, holeY: 1 },
      { id: 'VCC', number: 3, name: 'VCC', direction: 'power', schX: 0, schY: 3, side: 'left', holeX: 0, holeY: 2 },
      { id: 'GND', number: 4, name: 'GND', direction: 'gnd', schX: 0, schY: 4, side: 'left', holeX: 0, holeY: 3 },
    ],
    schematicVisual: {
      width: 6,
      height: 5,
      widget: 'tm1637_module',
      accentColor: '#10B981',
      primitives: [
        { type: 'rect', x: 8, y: 4, w: 106, h: 92, fill: '#0C1E2E', stroke: '#0EA5E9', strokeWidth: 1.5, rx: 4 },
      ],
    },
    perfboardVisual: {
      widthHoles: 6,
      heightHoles: 3,
      bodyStyle: 'module_pcb',
      bodyColor: '#0C4A6E',
      silkLabel: 'TM1637',
      accentColor: '#EF4444',
      widget: 'tm1637_module',
    },
    behavior: {
      kind: 'script',
      script: `if (state.edges === undefined) { state.edges = 0; state.prevClk = '0'; }
const clk = inputs.CLK === '1' ? '1' : '0';
if (state.prevClk === '0' && clk === '1') {
  state.edges = (state.edges + 1) % 10000;
}
state.prevClk = clk;
state.displayText = String(state.edges).padStart(4, '0');
return {};`,
    },
  },
  ...RETRO_COMPONENTS,
];

export const CATEGORY_LABELS: Record<ComponentDefinition['category'], string> = {
  board: 'Prototypové desky',
  inputs: 'Vstupy a ovládání',
  outputs: 'Výstupy a displeje',
  '74hct': 'Řada 74HCT',
  gal: 'GAL16V8 / 22V10',
  retro_cpu: 'Mikroprocesory (CPU)',
  retro_periph: 'Paměti & Periferie',
  mcu_audio: 'MCU a zvukové čipy',
  modules: 'Moduly (NE555, PAM...)',
  custom: 'Vlastní JSON',
};

export function buildComponentMap(customComponents: ComponentDefinition[]): Map<string, ComponentDefinition> {
  const map = new Map<string, ComponentDefinition>();
  for (const def of BUILTIN_COMPONENTS) {
    map.set(def.id, def);
  }
  for (const def of customComponents) {
    map.set(def.id, def);
  }
  return map;
}

export function getActiveBoardDef(
  project: CircuitProject,
  compMap: Map<string, ComponentDefinition>,
): ComponentDefinition {
  const requested = project.boardDefId ? compMap.get(project.boardDefId) : undefined;
  if (requested?.boardSpec) return requested;
  const fallback = compMap.get(DEFAULT_BOARD_DEF_ID);
  if (fallback?.boardSpec) return fallback;
  return BUILTIN_COMPONENTS[0];
}

export function expandBoardCopperTraces(spec: PerfboardBoardSpec): BoardCopperTrace[] {
  const result: BoardCopperTrace[] = [];
  const trenchSet = new Set(spec.trenchRows ?? []);
  const inBounds = (x: number, y: number) =>
    x >= 0 && x < spec.cols && y >= 0 && y < spec.rows && !trenchSet.has(y);

  let idx = 0;
  for (const pat of spec.copperPatterns ?? []) {
    if (pat.kind === 'horizontal_rail') {
      const holes: Point2D[] = [];
      for (let x = Math.max(0, pat.xStart); x <= Math.min(spec.cols - 1, pat.xEnd); x++) {
        if (inBounds(x, pat.y)) holes.push({ x, y: pat.y });
      }
      if (holes.length >= 2) {
        result.push({
          id: `pat_hr_${idx++}`,
          holes,
          railType: pat.railType ?? 'signal',
          label: pat.label,
        });
      }
    } else if (pat.kind === 'vertical_rail') {
      const holes: Point2D[] = [];
      for (let y = Math.max(0, pat.yStart); y <= Math.min(spec.rows - 1, pat.yEnd); y++) {
        if (inBounds(pat.x, y)) holes.push({ x: pat.x, y });
      }
      if (holes.length >= 2) {
        result.push({
          id: `pat_vr_${idx++}`,
          holes,
          railType: pat.railType ?? 'signal',
          label: pat.label,
        });
      }
    } else if (pat.kind === 'vertical_strips') {
      const step = Math.max(1, pat.stepX ?? 1);
      for (let x = Math.max(0, pat.xStart); x <= Math.min(spec.cols - 1, pat.xEnd); x += step) {
        const holes: Point2D[] = [];
        for (let y = Math.max(0, pat.yStart); y <= Math.min(spec.rows - 1, pat.yEnd); y++) {
          if (inBounds(x, y)) holes.push({ x, y });
        }
        if (holes.length >= 2) {
          result.push({ id: `pat_vs_${idx++}`, holes, railType: 'signal' });
        }
      }
    } else if (pat.kind === 'horizontal_strips') {
      const segLen = Math.max(2, pat.segmentLength ?? spec.cols);
      const gap = Math.max(0, pat.gap ?? 0);
      for (let y = Math.max(0, pat.yStart); y <= Math.min(spec.rows - 1, pat.yEnd); y++) {
        if (trenchSet.has(y)) continue;
        let x = Math.max(0, pat.xStart);
        const xLimit = Math.min(spec.cols - 1, pat.xEnd);
        while (x <= xLimit) {
          const holes: Point2D[] = [];
          for (let k = 0; k < segLen && x + k <= xLimit; k++) {
            if (inBounds(x + k, y)) holes.push({ x: x + k, y });
          }
          if (holes.length >= 2) {
            result.push({ id: `pat_hs_${idx++}`, holes, railType: 'signal' });
          }
          x += segLen + gap;
        }
      }
    }
  }

  for (const tr of spec.copperTraces ?? []) {
    const holes = tr.holes.filter((h) => inBounds(h.x, h.y));
    if (holes.length >= 2) {
      result.push({
        ...tr,
        id: tr.id ?? `trace_${idx++}`,
        holes,
      });
    }
  }

  return result;
}
