import {
  ANALYZER_CHANNEL_COLORS,
  AnalyzerChannel,
  CircuitProject,
  ComponentInstance,
  NetLabel,
  SCOPE_CHANNEL_COLORS,
  ScopeProbe,
} from '../types/circuit';
import { BUILTIN_COMPONENTS } from './componentLibrary';
import {
  ROM_PRESET_65C02,
  ROM_PRESET_68000,
  ROM_PRESET_AM188,
  ROM_PRESET_Z80,
} from './retroComponents';

const DEF_BY_ID = new Map(BUILTIN_COMPONENTS.map((d) => [d.id, d]));

/**
 * Places NetLabels at the exact schematic grid coordinates of specified component pins
 * (works for rotation = 0), keeping large microcomputer bus schematics clean and zero-error.
 */
function buildPinNetLabels(
  components: ComponentInstance[],
  bindings: Record<string, Record<string, string>>,
): NetLabel[] {
  const labels: NetLabel[] = [];
  let seq = 1;
  for (const inst of components) {
    const map = bindings[inst.instanceId];
    if (!map) continue;
    const def = DEF_BY_ID.get(inst.defId);
    if (!def) continue;
    for (const [pinId, netName] of Object.entries(map)) {
      const pin = def.pins.find((p) => p.id === pinId);
      if (!pin) continue;
      labels.push({
        id: `nl_${inst.instanceId}_${seq++}`,
        name: netName,
        x: inst.schX + pin.schX,
        y: inst.schY + pin.schY,
      });
    }
  }
  return labels;
}

function busBind(
  pinPrefix: string,
  netPrefix: string,
  count: number,
  pinStart = 0,
  netStart = 0,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    out[`${pinPrefix}${pinStart + i}`] = `${netPrefix}${netStart + i}`;
  }
  return out;
}

function makeDefaultProbes(
  targets: Array<{ label: string; target: string | null }>,
): ScopeProbe[] {
  return Array.from({ length: 4 }, (_, i) => ({
    channel: i,
    label: targets[i]?.label ?? `CH${i + 1}`,
    color: SCOPE_CHANNEL_COLORS[i],
    target: targets[i]?.target ?? null,
    enabled: Boolean(targets[i]?.target),
    voltsPerDiv: 2,
    offsetDiv: 1.5 - i * 1.1,
  }));
}

function makeDefaultAnalyzer(
  targets: Array<{ label: string; target: string | null }>,
): AnalyzerChannel[] {
  return Array.from({ length: 16 }, (_, i) => ({
    channel: i,
    label: targets[i]?.label ?? `D${i}`,
    color: ANALYZER_CHANNEL_COLORS[i],
    target: targets[i]?.target ?? null,
    enabled: Boolean(targets[i]?.target),
  }));
}

export const DEMO_PROJECTS: CircuitProject[] = [
  // ================= DEMO 1: 74HCT Čítač + Dekodér + 7-Segment + LED Bar =================
  {
    id: 'demo-74hct-counter',
    name: '74HCT161 Čítač, 74HCT138 Dekodér & Displeje',
    description:
      'Kompletní ukázka logiky 74HCT: hodinový generátor pohání 4bitový čítač 74HCT161 s předvolbou z DIP-4 a tlačítkem RESET, výstup zobrazuje 7-segmentový HEX displej a dekodér 74HCT138 na 8bitovém LED baru.',
    author: 'LogiLab Bench',
    updatedAt: '2026-12-22',
    components: [
      {
        instanceId: 'clk1',
        defId: 'clock_gen',
        designator: 'CLK1',
        schX: 3,
        schY: 4,
        schRotation: 0,
        boardX: 2,
        boardY: 2,
        boardRotation: 0,
        config: { freqHz: 2.5, enabled: true },
      },
      {
        instanceId: 'btn_rst',
        defId: 'push_button',
        designator: 'BTN1',
        schX: 3,
        schY: 8,
        schRotation: 0,
        boardX: 2,
        boardY: 6,
        boardRotation: 0,
        config: { pressed: false, activeLow: true },
      },
      {
        instanceId: 'dip4_preset',
        defId: 'dip_sw_4',
        designator: 'DSW1',
        schX: 3,
        schY: 13,
        schRotation: 0,
        boardX: 2,
        boardY: 11,
        boardRotation: 0,
        config: { bits: [1, 0, 1, 0] },
      },
      {
        instanceId: 'btn_load',
        defId: 'push_button',
        designator: 'BTN2',
        schX: 3,
        schY: 19,
        schRotation: 0,
        boardX: 2,
        boardY: 17,
        boardRotation: 0,
        config: { pressed: false, activeLow: true },
      },
      {
        instanceId: 'u1_161',
        defId: '74hct161',
        designator: 'U1',
        schX: 12,
        schY: 5,
        schRotation: 0,
        boardX: 9,
        boardY: 4,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'hex1',
        defId: 'seven_seg_hex',
        designator: 'HEX1',
        schX: 24,
        schY: 2,
        schRotation: 0,
        boardX: 16,
        boardY: 2,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'u2_138',
        defId: '74hct138',
        designator: 'U2',
        schX: 23,
        schY: 10,
        schRotation: 0,
        boardX: 16,
        boardY: 10,
        boardRotation: 0,
        config: { activeHighMode: true },
      },
      {
        instanceId: 'bar1',
        defId: 'led_bar_8',
        designator: 'BAR1',
        schX: 33,
        schY: 10,
        schRotation: 0,
        boardX: 23,
        boardY: 10,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'led_rco',
        defId: 'led_amber',
        designator: 'D1',
        schX: 33,
        schY: 4,
        schRotation: 0,
        boardX: 24,
        boardY: 4,
        boardRotation: 0,
        config: {},
      },
    ],
    schematicWires: [
      // CLK1 -> U1.CLK
      { id: 'w1', points: [{ x: 7, y: 5 }, { x: 10, y: 5 }, { x: 10, y: 6 }, { x: 12, y: 6 }] },
      // BTN1 (activeLow) -> U1./CLR
      { id: 'w2', points: [{ x: 6, y: 9 }, { x: 9, y: 9 }, { x: 9, y: 7 }, { x: 12, y: 7 }] },
      // BTN2 (activeLow) -> U1./LOAD
      { id: 'w3', points: [{ x: 6, y: 20 }, { x: 10, y: 20 }, { x: 10, y: 8 }, { x: 12, y: 8 }] },
      // DIP4 -> U1.D0..D3 (clean non-overlapping channels)
      { id: 'w4', points: [{ x: 7, y: 14 }, { x: 8, y: 14 }, { x: 8, y: 11 }, { x: 12, y: 11 }] },
      { id: 'w5', points: [{ x: 7, y: 15 }, { x: 9, y: 15 }, { x: 9, y: 12 }, { x: 12, y: 12 }] },
      { id: 'w6', points: [{ x: 7, y: 16 }, { x: 10, y: 16 }, { x: 10, y: 13 }, { x: 12, y: 13 }] },
      { id: 'w7', points: [{ x: 7, y: 17 }, { x: 11, y: 17 }, { x: 11, y: 14 }, { x: 12, y: 14 }] },
      // U1.Q0..Q3 -> HEX1.D0..D3
      { id: 'w8', points: [{ x: 18, y: 6 }, { x: 20, y: 6 }, { x: 20, y: 3 }, { x: 24, y: 3 }] },
      { id: 'w9', points: [{ x: 18, y: 7 }, { x: 21, y: 7 }, { x: 21, y: 4 }, { x: 24, y: 4 }] },
      { id: 'w10', points: [{ x: 18, y: 8 }, { x: 22, y: 8 }, { x: 22, y: 5 }, { x: 24, y: 5 }] },
      { id: 'w11', points: [{ x: 18, y: 9 }, { x: 23, y: 9 }, { x: 23, y: 6 }, { x: 24, y: 6 }] },
      // Tap Q0..Q2 -> U2.A0..A2 (joined explicitly via schematicJunctions j1..j3)
      { id: 'w12', points: [{ x: 20, y: 6 }, { x: 20, y: 11 }, { x: 23, y: 11 }] },
      { id: 'w13', points: [{ x: 21, y: 7 }, { x: 21, y: 12 }, { x: 23, y: 12 }] },
      { id: 'w14', points: [{ x: 22, y: 8 }, { x: 22, y: 13 }, { x: 23, y: 13 }] },
      // U1.RCO -> D1.A (crosses w12..w14 WITHOUT junctions — stays electrically isolated!)
      { id: 'w15', points: [{ x: 18, y: 10 }, { x: 30, y: 10 }, { x: 30, y: 5 }, { x: 33, y: 5 }] },
      // U2.Y0..Y7 -> BAR1.D0..D7
      { id: 'w16', points: [{ x: 29, y: 11 }, { x: 33, y: 11 }] },
      { id: 'w17', points: [{ x: 29, y: 12 }, { x: 33, y: 12 }] },
      { id: 'w18', points: [{ x: 29, y: 13 }, { x: 33, y: 13 }] },
      { id: 'w19', points: [{ x: 29, y: 14 }, { x: 33, y: 14 }] },
      { id: 'w20', points: [{ x: 29, y: 15 }, { x: 33, y: 15 }] },
      { id: 'w21', points: [{ x: 29, y: 16 }, { x: 33, y: 16 }] },
      { id: 'w22', points: [{ x: 29, y: 17 }, { x: 33, y: 17 }] },
      { id: 'w23', points: [{ x: 29, y: 18 }, { x: 33, y: 18 }] },
    ],
    schematicJunctions: [
      { id: 'j_q0', x: 20, y: 6 },
      { id: 'j_q1', x: 21, y: 7 },
      { id: 'j_q2', x: 22, y: 8 },
    ],
    netLabels: [
      { id: 'nl1', name: 'CLK', x: 10, y: 5 },
      { id: 'nl2', name: 'Q0', x: 20, y: 6 },
      { id: 'nl3', name: 'Q1', x: 21, y: 7 },
      { id: 'nl4', name: 'Q2', x: 22, y: 8 },
    ],
    // Partially routed on 30x30 perfboard so user immediately sees BOTH realistic colored jumpers AND live ratsnest airwires!
    perfboardWires: [
      { id: 'bw1', color: 'yellow', layer: 'top', points: [{ x: 4, y: 2 }, { x: 7, y: 2 }, { x: 7, y: 5 }, { x: 9, y: 5 }] },
      { id: 'bw2', color: 'red', layer: 'top', points: [{ x: 2, y: 6 }, { x: 6, y: 6 }, { x: 6, y: 4 }, { x: 9, y: 4 }] },
      { id: 'bw3', color: 'blue', layer: 'top', points: [{ x: 12, y: 6 }, { x: 14, y: 6 }, { x: 14, y: 2 }, { x: 16, y: 2 }] },
      { id: 'bw4', color: 'green', layer: 'top', points: [{ x: 12, y: 7 }, { x: 15, y: 7 }, { x: 15, y: 3 }, { x: 16, y: 3 }] },
      { id: 'bw5', color: 'cyan', layer: 'bottom', points: [{ x: 12, y: 8 }, { x: 14, y: 8 }, { x: 14, y: 4 }, { x: 16, y: 4 }] },
      { id: 'bw6', color: 'orange', layer: 'bottom', points: [{ x: 12, y: 9 }, { x: 15, y: 9 }, { x: 15, y: 5 }, { x: 16, y: 5 }] },
    ],
    scopeProbes: makeDefaultProbes([
      { label: 'CLK', target: 'clk1:CLK' },
      { label: 'Q0', target: 'u1_161:Q0' },
      { label: 'Q1', target: 'u1_161:Q1' },
      { label: 'Q2', target: 'u1_161:Q2' },
    ]),
    analyzerChannels: makeDefaultAnalyzer([
      { label: 'CLK', target: 'clk1:CLK' },
      { label: 'Q0', target: 'u1_161:Q0' },
      { label: 'Q1', target: 'u1_161:Q1' },
      { label: 'Q2', target: 'u1_161:Q2' },
      { label: 'Q3', target: 'u1_161:Q3' },
      { label: 'RCO', target: 'u1_161:RCO' },
      { label: 'Y0', target: 'u2_138:Y0' },
      { label: 'Y1', target: 'u2_138:Y1' },
      { label: 'Y2', target: 'u2_138:Y2' },
      { label: 'Y3', target: 'u2_138:Y3' },
    ]),
  },

  // ================= DEMO 2: GAL16V8 Programovatelná logika + DIP-8 + LED Bar =================
  {
    id: 'demo-gal16v8-lab',
    name: 'GAL16V8 Programovatelná Logika & DIP-8',
    description:
      'Testovací přípravek pro GAL16V8 s 8bitovým DIP přepínačem, hodinovým signálem pro registrované makrobuňky (.D), 8bitovým LED barem a HEX displejem. Klikněte na GAL1 a upravujte rovnice za běhu!',
    author: 'LogiLab Bench',
    updatedAt: '2026-12-22',
    components: [
      {
        instanceId: 'clk_gal',
        defId: 'clock_gen',
        designator: 'CLK1',
        schX: 3,
        schY: 3,
        schRotation: 0,
        boardX: 2,
        boardY: 2,
        boardRotation: 0,
        config: { freqHz: 2, enabled: true },
      },
      {
        instanceId: 'dip8_gal',
        defId: 'dip_sw_8',
        designator: 'DSW1',
        schX: 3,
        schY: 7,
        schRotation: 0,
        boardX: 2,
        boardY: 7,
        boardRotation: 0,
        config: { bits: [1, 0, 0, 1, 0, 0, 0, 0] },
      },
      {
        instanceId: 'gal1',
        defId: 'gal16v8',
        designator: 'GAL1',
        schX: 13,
        schY: 6,
        schRotation: 0,
        boardX: 10,
        boardY: 5,
        boardRotation: 0,
        config: {
          device: 'GAL16V8',
          equations: `// GAL16V8 Adresový dekodér + registrovaný dělič na IO7
IO0 = !I1 & !I2 & !I3
IO1 =  I1 & !I2 & !I3
IO2 = !I1 &  I2 & !I3
IO3 =  I1 &  I2 & !I3
IO4 = I1 ^ I2
IO5 = I3 | I4
IO6 = I1 & I4
IO7.D = !IO7`,
        },
      },
      {
        instanceId: 'bar_gal',
        defId: 'led_bar_8',
        designator: 'BAR1',
        schX: 25,
        schY: 6,
        schRotation: 0,
        boardX: 19,
        boardY: 6,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'hex_gal',
        defId: 'seven_seg_hex',
        designator: 'HEX1',
        schX: 25,
        schY: 16,
        schRotation: 0,
        boardX: 19,
        boardY: 16,
        boardRotation: 0,
        config: {},
      },
    ],
    schematicWires: [
      { id: 'gw_clk', points: [{ x: 7, y: 4 }, { x: 10, y: 4 }, { x: 10, y: 7 }, { x: 13, y: 7 }] },
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `gw_in_${i}`,
        points: [{ x: 7, y: 8 + i }, { x: 13, y: 8 + i }],
      })),
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `gw_out_${i}`,
        points: [{ x: 19, y: 7 + i }, { x: 25, y: 7 + i }],
      })),
      // Tap IO0..IO3 to HEX1
      { id: 'gw_h0', points: [{ x: 21, y: 7 }, { x: 21, y: 17 }, { x: 25, y: 17 }] },
      { id: 'gw_h1', points: [{ x: 22, y: 8 }, { x: 22, y: 18 }, { x: 25, y: 18 }] },
      { id: 'gw_h2', points: [{ x: 23, y: 9 }, { x: 23, y: 19 }, { x: 25, y: 19 }] },
      { id: 'gw_h3', points: [{ x: 24, y: 10 }, { x: 24, y: 20 }, { x: 25, y: 20 }] },
    ],
    schematicJunctions: [
      { id: 'gj_0', x: 21, y: 7 },
      { id: 'gj_1', x: 22, y: 8 },
      { id: 'gj_2', x: 23, y: 9 },
      { id: 'gj_3', x: 24, y: 10 },
    ],
    netLabels: [
      { id: 'gnl1', name: 'GAL_CLK', x: 10, y: 4 },
    ],
    perfboardWires: [
      { id: 'gbw1', color: 'yellow', layer: 'top', points: [{ x: 4, y: 2 }, { x: 8, y: 2 }, { x: 8, y: 5 }, { x: 10, y: 5 }] },
      { id: 'gbw2', color: 'blue', layer: 'top', points: [{ x: 5, y: 7 }, { x: 7, y: 7 }, { x: 7, y: 6 }, { x: 10, y: 6 }] },
      { id: 'gbw3', color: 'blue', layer: 'top', points: [{ x: 5, y: 8 }, { x: 8, y: 8 }, { x: 8, y: 7 }, { x: 10, y: 7 }] },
    ],
    scopeProbes: makeDefaultProbes([
      { label: 'CLK', target: 'clk_gal:CLK' },
      { label: 'IO7 (REG)', target: 'gal1:IO7' },
      { label: 'IO4 (XOR)', target: 'gal1:IO4' },
      { label: 'IO0 (DEC)', target: 'gal1:IO0' },
    ]),
    analyzerChannels: makeDefaultAnalyzer([
      { label: 'CLK', target: 'clk_gal:CLK' },
      { label: 'I1', target: 'dip8_gal:Q0' },
      { label: 'I2', target: 'dip8_gal:Q1' },
      { label: 'I3', target: 'dip8_gal:Q2' },
      { label: 'IO0', target: 'gal1:IO0' },
      { label: 'IO1', target: 'gal1:IO1' },
      { label: 'IO4', target: 'gal1:IO4' },
      { label: 'IO7.D', target: 'gal1:IO7' },
    ]),
  },

  // ================= DEMO 3: ATmega328P + SN76489AN Retro Sound Synth =================
  {
    id: 'demo-atmega-sn76489',
    name: 'ATmega328P + SN76489AN Retro Zvukový Synth',
    description:
      'Mikrokontrolér ATmega328P řídí po 8bitové datové sběrnici D0–D7 a signálu /WE retro zvukový čip SN76489AN připojený na zesilovač PAM8403 (zapněte zvuk nahoře v liště!).',
    author: 'LogiLab Bench',
    updatedAt: '2026-12-22',
    components: [
      {
        instanceId: 'btn_mcu_rst',
        defId: 'push_button',
        designator: 'BTN1',
        schX: 2,
        schY: 4,
        schRotation: 0,
        boardX: 2,
        boardY: 2,
        boardRotation: 0,
        config: { pressed: false, activeLow: true },
      },
      {
        instanceId: 'mcu1',
        defId: 'atmega328p',
        designator: 'MCU1',
        schX: 8,
        schY: 4,
        schRotation: 0,
        boardX: 7,
        boardY: 4,
        boardRotation: 0,
        config: {
          tempoTicks: 16,
          userScript: `// ATmega328P sekvencer zapisující chiptune tóny do SN76489AN přes D0–D7 a /WE (PB0)
const melody = [0x1FE, 0x1CA, 0x198, 0x16B, 0x143, 0x16B, 0x198, 0x1CA, 0x1FE, 0x198, 0x143, 0x0FF];
const bass = [0x3FC, 0x3FC, 0x330, 0x330, 0x286, 0x286, 0x330, 0x394];
if (state.step === undefined) { state.step = 0; state.noteIdx = 0; state.dataByte = 0; state.we = 1; }
const pace = Number(config.tempoTicks ?? 16);
state.step++;
const slot = state.step % pace;
const t0 = melody[state.noteIdx % melody.length];
const t1 = bass[state.noteIdx % bass.length];
if (slot === 1) { state.dataByte = 0x80 | (t0 & 0x0F); state.we = 0; }
else if (slot === 2) { state.we = 1; }
else if (slot === 3) { state.dataByte = (t0 >> 4) & 0x3F; state.we = 0; }
else if (slot === 4) { state.we = 1; }
else if (slot === 5) { state.dataByte = 0x92; state.we = 0; }
else if (slot === 6) { state.we = 1; }
else if (slot === 7) { state.dataByte = 0xA0 | (t1 & 0x0F); state.we = 0; }
else if (slot === 8) { state.we = 1; }
else if (slot === 9) { state.dataByte = (t1 >> 4) & 0x3F; state.we = 0; }
else if (slot === 10) { state.we = 1; }
else if (slot === 11) { state.dataByte = 0xB4; state.we = 0; }
else if (slot === 12) { state.we = 1; }
else if (slot === pace - 1) { state.noteIdx = (state.noteIdx + 1) % melody.length; state.we = 1; }
else { state.we = 1; }
const out = {};
for (let b = 0; b < 8; b++) out['PD' + b] = ((state.dataByte >> b) & 1) ? '1' : '0';
out.PB0 = state.we ? '1' : '0';
out.PB1 = (state.noteIdx & 1) ? '1' : '0';
out.PB2 = (state.noteIdx & 2) ? '1' : '0';
out.PB3 = (state.noteIdx & 4) ? '1' : '0';
out.PB4 = (state.noteIdx & 8) ? '1' : '0';
return out;`,
        },
      },
      {
        instanceId: 'snd1',
        defId: 'sn76489an',
        designator: 'SND1',
        schX: 20,
        schY: 5,
        schRotation: 0,
        boardX: 16,
        boardY: 6,
        boardRotation: 0,
        config: { clockMhz: 3.579545 },
      },
      {
        instanceId: 'amp1',
        defId: 'mod_pam8403',
        designator: 'AMP1',
        schX: 30,
        schY: 9,
        schRotation: 0,
        boardX: 23,
        boardY: 10,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'bar_bus',
        defId: 'led_bar_8',
        designator: 'BAR1',
        schX: 30,
        schY: 16,
        schRotation: 0,
        boardX: 23,
        boardY: 16,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'hex_note',
        defId: 'seven_seg_hex',
        designator: 'HEX1',
        schX: 20,
        schY: 16,
        schRotation: 0,
        boardX: 15,
        boardY: 18,
        boardRotation: 0,
        config: {},
      },
    ],
    schematicWires: [
      // BTN1 -> MCU1./RST
      { id: 'sw_rst', points: [{ x: 5, y: 5 }, { x: 8, y: 5 }] },
      // MCU1.PB0 (/WE) -> SND1./WE
      { id: 'sw_we', points: [{ x: 14, y: 5 }, { x: 28, y: 5 }, { x: 28, y: 6 }, { x: 26, y: 6 }] },
      // MCU1.PB1..PB4 -> HEX1.D0..D3 (note index)
      { id: 'sw_n0', points: [{ x: 14, y: 6 }, { x: 17, y: 6 }, { x: 17, y: 17 }, { x: 20, y: 17 }] },
      { id: 'sw_n1', points: [{ x: 14, y: 7 }, { x: 16, y: 7 }, { x: 16, y: 18 }, { x: 20, y: 18 }] },
      { id: 'sw_n2', points: [{ x: 14, y: 8 }, { x: 15, y: 8 }, { x: 15, y: 19 }, { x: 20, y: 19 }] },
      { id: 'sw_n3', points: [{ x: 14, y: 9 }, { x: 14, y: 20 }, { x: 20, y: 20 }] },
      // SND1.AUDIO -> AMP1.L-IN & R-IN
      { id: 'sw_aud', points: [{ x: 26, y: 10 }, { x: 30, y: 10 }] },
      { id: 'sw_aud2', points: [{ x: 28, y: 10 }, { x: 28, y: 11 }, { x: 30, y: 11 }] },
    ],
    schematicJunctions: [
      { id: 'sj_aud', x: 28, y: 10 },
    ],
    // Use clean Net Labels for the 8-bit data bus D0..D7 between ATmega328P, SN76489AN, and LED Bar!
    netLabels: [
      ...Array.from({ length: 8 }, (_, b) => ({
        id: `nl_mcu_d${b}`,
        name: `D${b}`,
        x: 8,
        y: 6 + b,
      })),
      ...Array.from({ length: 8 }, (_, b) => ({
        id: `nl_snd_d${b}`,
        name: `D${b}`,
        x: 20,
        y: 6 + b,
      })),
      ...Array.from({ length: 8 }, (_, b) => ({
        id: `nl_bar_d${b}`,
        name: `D${b}`,
        x: 30,
        y: 17 + b,
      })),
    ],
    perfboardWires: [
      { id: 'sbw1', color: 'yellow', layer: 'top', points: [{ x: 7, y: 17 }, { x: 13, y: 17 }, { x: 13, y: 10 }, { x: 16, y: 10 }] },
      { id: 'sbw2', color: 'green', layer: 'top', points: [{ x: 16, y: 12 }, { x: 21, y: 12 }, { x: 21, y: 10 }, { x: 23, y: 10 }] },
    ],
    scopeProbes: makeDefaultProbes([
      { label: '/WE', target: 'mcu1:PB0' },
      { label: 'AUDIO', target: 'snd1:AUDIO' },
      { label: 'D7 (LATCH)', target: 'mcu1:PD7' },
      { label: 'D0', target: 'mcu1:PD0' },
    ]),
    analyzerChannels: makeDefaultAnalyzer([
      { label: '/WE', target: 'mcu1:PB0' },
      { label: 'D0', target: 'mcu1:PD0' },
      { label: 'D1', target: 'mcu1:PD1' },
      { label: 'D2', target: 'mcu1:PD2' },
      { label: 'D3', target: 'mcu1:PD3' },
      { label: 'D4', target: 'mcu1:PD4' },
      { label: 'D5', target: 'mcu1:PD5' },
      { label: 'D6', target: 'mcu1:PD6' },
      { label: 'D7', target: 'mcu1:PD7' },
      { label: 'AUDIO', target: 'snd1:AUDIO' },
    ]),
  },

  // ================= DEMO 4: W65C02S Mikropočítač (65C02 + 6522 VIA + 6551 ACIA) =================
  (() => {
    const components: ComponentInstance[] = [
      {
        instanceId: 'clk_6502',
        defId: 'clock_gen',
        designator: 'CLK1',
        schX: 2,
        schY: 2,
        schRotation: 0,
        boardX: 3,
        boardY: 4,
        boardRotation: 0,
        config: { freqHz: 15, enabled: true },
      },
      {
        instanceId: 'rst_6502',
        defId: 'push_button',
        designator: 'RST',
        schX: 2,
        schY: 6,
        schRotation: 0,
        boardX: 3,
        boardY: 10,
        boardRotation: 0,
        config: { pressed: false, activeLow: true },
      },
      {
        instanceId: 'gal_6502',
        defId: 'gal16v8',
        designator: 'GAL1',
        schX: 2,
        schY: 12,
        schRotation: 0,
        boardX: 11,
        boardY: 5,
        boardRotation: 0,
        config: {
          device: 'GAL16V8',
          equations: `// W65C02S Adresový dekodér (I1=A15, I2=A14, I3=A13)
IO0 = !I1
IO1 = I1 | I2
IO2 = I1 | !I2 | I3
IO3 = I1 | !I2 | !I3`,
        },
      },
      {
        instanceId: 'cpu_6502',
        defId: 'w65c02s',
        designator: 'CPU1',
        schX: 14,
        schY: 2,
        schRotation: 0,
        boardX: 21,
        boardY: 4,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'rom_6502',
        defId: 'rom_28c256',
        designator: 'ROM1',
        schX: 28,
        schY: 2,
        schRotation: 0,
        boardX: 35,
        boardY: 4,
        boardRotation: 0,
        config: {
          baseAddr: 0x8000,
          fillByte: 0xea,
          hexImage: ROM_PRESET_65C02,
        },
      },
      {
        instanceId: 'ram_6502',
        defId: 'ram_62256',
        designator: 'RAM1',
        schX: 41,
        schY: 2,
        schRotation: 0,
        boardX: 47,
        boardY: 4,
        boardRotation: 0,
        config: { baseAddr: 0x0000 },
      },
      {
        instanceId: 'via_6502',
        defId: 'via_6522',
        designator: 'VIA1',
        schX: 14,
        schY: 22,
        schRotation: 0,
        boardX: 21,
        boardY: 28,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'acia_6502',
        defId: 'acia_6551',
        designator: 'ACIA1',
        schX: 28,
        schY: 22,
        schRotation: 0,
        boardX: 35,
        boardY: 28,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'bar_6502',
        defId: 'led_bar_8',
        designator: 'BAR1',
        schX: 41,
        schY: 22,
        schRotation: 0,
        boardX: 47,
        boardY: 28,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'hex_6502',
        defId: 'seven_seg_hex',
        designator: 'HEX1',
        schX: 41,
        schY: 32,
        schRotation: 0,
        boardX: 58,
        boardY: 28,
        boardRotation: 0,
        config: {},
      },
    ];

    const netLabels = buildPinNetLabels(components, {
      clk_6502: { CLK: 'PHI2' },
      rst_6502: { OUT: '/RES' },
      gal_6502: {
        I1: 'A15',
        I2: 'A14',
        I3: 'A13',
        IO0: '/ROM_CE',
        IO1: '/RAM_CE',
        IO2: '/VIA_CS2',
        IO3: '/ACIA_CS1',
      },
      cpu_6502: {
        PHI2: 'PHI2',
        '/RES': '/RES',
        RWB: 'RWB',
        ...busBind('D', 'D', 8),
        ...busBind('A', 'A', 16),
      },
      rom_6502: {
        '/CE': '/ROM_CE',
        ...busBind('A', 'A', 15),
        ...busBind('D', 'D', 8),
      },
      ram_6502: {
        '/CE': '/RAM_CE',
        '/WE': 'RWB',
        ...busBind('A', 'A', 15),
        ...busBind('D', 'D', 8),
      },
      via_6502: {
        PHI2: 'PHI2',
        '/RES': '/RES',
        '/CS2': '/VIA_CS2',
        RWB: 'RWB',
        ...busBind('RS', 'A', 4),
        ...busBind('D', 'D', 8),
        ...busBind('PA', 'PA', 8),
        ...busBind('PB', 'PB', 4),
      },
      acia_6502: {
        PHI2: 'PHI2',
        '/RES': '/RES',
        '/CS1': '/ACIA_CS1',
        RWB: 'RWB',
        RS0: 'A0',
        RS1: 'A1',
        ...busBind('D', 'D', 8),
      },
      bar_6502: busBind('D', 'PA', 8),
      hex_6502: busBind('D', 'PB', 4),
    });

    return {
      id: 'demo-65c02-computer',
      name: '65C02 Mikropočítač (VIA 6522 + ACIA 6551)',
      description:
        'Plně funkční 8bitový počítač s W65C02S, 32KB ROM ($8000), 32KB SRAM ($0000), 6522 VIA ($4000), 6551 ACIA ($6000) a dekodérem GAL16V8. Klikněte na CPU1 pro živé registry a na ACIA1 pro sériový terminál!',
      author: 'LogiLab Bench',
      updatedAt: '2026-12-22',
      boardDefId: 'board_motherboard_80x50',
      components,
      schematicWires: [],
      schematicJunctions: [],
      netLabels,
      perfboardWires: [],
      scopeProbes: makeDefaultProbes([
        { label: 'PHI2', target: 'clk_6502:CLK' },
        { label: 'R/W', target: 'cpu_6502:RWB' },
        { label: 'SYNC', target: 'cpu_6502:SYNC' },
        { label: 'PA0', target: 'via_6502:PA0' },
      ]),
      analyzerChannels: makeDefaultAnalyzer([
        { label: 'PHI2', target: 'clk_6502:CLK' },
        { label: 'R/W', target: 'cpu_6502:RWB' },
        { label: '/ROM', target: 'gal_6502:IO0' },
        { label: '/RAM', target: 'gal_6502:IO1' },
        { label: '/VIA', target: 'gal_6502:IO2' },
        { label: '/ACIA', target: 'gal_6502:IO3' },
        { label: 'D0', target: 'cpu_6502:D0' },
        { label: 'D1', target: 'cpu_6502:D1' },
        { label: 'D2', target: 'cpu_6502:D2' },
        { label: 'D3', target: 'cpu_6502:D3' },
      ]),
    };
  })(),

  // ================= DEMO 5: Z80 Mikropočítač (Z80A + Z80 PIO + Z80 SIO) =================
  (() => {
    const components: ComponentInstance[] = [
      {
        instanceId: 'clk_z80',
        defId: 'clock_gen',
        designator: 'CLK1',
        schX: 2,
        schY: 2,
        schRotation: 0,
        boardX: 3,
        boardY: 4,
        boardRotation: 0,
        config: { freqHz: 15, enabled: true },
      },
      {
        instanceId: 'rst_z80',
        defId: 'push_button',
        designator: 'RST',
        schX: 2,
        schY: 6,
        schRotation: 0,
        boardX: 3,
        boardY: 10,
        boardRotation: 0,
        config: { pressed: false, activeLow: true },
      },
      {
        instanceId: 'gal_z80',
        defId: 'gal16v8',
        designator: 'GAL1',
        schX: 2,
        schY: 12,
        schRotation: 0,
        boardX: 11,
        boardY: 5,
        boardRotation: 0,
        config: {
          device: 'GAL16V8',
          equations: `// Z80 Adresový a I/O dekodér (I1=/MREQ, I2=A15, I3=A2)
IO0 = I1 | I2
IO1 = I1 | !I2
IO2 = I3
IO3 = !I3`,
        },
      },
      {
        instanceId: 'cpu_z80',
        defId: 'z80_cpu',
        designator: 'CPU1',
        schX: 14,
        schY: 2,
        schRotation: 0,
        boardX: 21,
        boardY: 4,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'rom_z80',
        defId: 'rom_28c256',
        designator: 'ROM1',
        schX: 28,
        schY: 2,
        schRotation: 0,
        boardX: 35,
        boardY: 4,
        boardRotation: 0,
        config: {
          baseAddr: 0x0000,
          fillByte: 0x00,
          hexImage: ROM_PRESET_Z80,
        },
      },
      {
        instanceId: 'ram_z80',
        defId: 'ram_62256',
        designator: 'RAM1',
        schX: 41,
        schY: 2,
        schRotation: 0,
        boardX: 47,
        boardY: 4,
        boardRotation: 0,
        config: { baseAddr: 0x8000 },
      },
      {
        instanceId: 'pio_z80',
        defId: 'z80_pio',
        designator: 'PIO1',
        schX: 14,
        schY: 23,
        schRotation: 0,
        boardX: 21,
        boardY: 28,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'sio_z80',
        defId: 'z80_sio',
        designator: 'SIO1',
        schX: 28,
        schY: 23,
        schRotation: 0,
        boardX: 35,
        boardY: 28,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'bar_z80',
        defId: 'led_bar_8',
        designator: 'BAR1',
        schX: 41,
        schY: 23,
        schRotation: 0,
        boardX: 47,
        boardY: 28,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'hex_z80',
        defId: 'seven_seg_hex',
        designator: 'HEX1',
        schX: 41,
        schY: 33,
        schRotation: 0,
        boardX: 58,
        boardY: 28,
        boardRotation: 0,
        config: {},
      },
    ];

    const netLabels = buildPinNetLabels(components, {
      clk_z80: { CLK: 'CLK' },
      rst_z80: { OUT: '/RESET' },
      gal_z80: {
        I1: '/MREQ',
        I2: 'A15',
        I3: 'A2',
        IO0: '/ROM_CE',
        IO1: '/RAM_CE',
        IO2: '/PIO_CE',
        IO3: '/SIO_CE',
      },
      cpu_z80: {
        CLK: 'CLK',
        '/RESET': '/RESET',
        '/MREQ': '/MREQ',
        '/IORQ': '/IORQ',
        '/RD': '/RD',
        '/WR': '/WR',
        ...busBind('D', 'D', 8),
        ...busBind('A', 'A', 16),
      },
      rom_z80: {
        '/CE': '/ROM_CE',
        '/OE': '/RD',
        ...busBind('A', 'A', 15),
        ...busBind('D', 'D', 8),
      },
      ram_z80: {
        '/CE': '/RAM_CE',
        '/OE': '/RD',
        '/WE': '/WR',
        ...busBind('A', 'A', 15),
        ...busBind('D', 'D', 8),
      },
      pio_z80: {
        CLK: 'CLK',
        '/CE': '/PIO_CE',
        '/IORQ': '/IORQ',
        '/RD': '/RD',
        '/WR': '/WR',
        B_A: 'A0',
        C_D: 'A1',
        ...busBind('D', 'D', 8),
        ...busBind('PA', 'PA', 8),
      },
      sio_z80: {
        CLK: 'CLK',
        '/CE': '/SIO_CE',
        '/IORQ': '/IORQ',
        '/RD': '/RD',
        '/WR': '/WR',
        C_D: 'A0',
        ...busBind('D', 'D', 8),
      },
      bar_z80: busBind('D', 'PA', 8),
      hex_z80: busBind('D', 'PA', 4),
    });

    return {
      id: 'demo-z80-sbc',
      name: 'Z80 Mikropočítač (PIO + SIO + GAL16V8)',
      description:
        'Klasický mikropočítač Zilog Z80A se 32KB ROM ($0000), 32KB RAM ($8000), Z80 PIO (porty $00–$03), Z80 SIO terminálem ($04–$07) a dekodérem GAL16V8. Lze snadno vyměnit CPU1 za Z180!',
      author: 'LogiLab Bench',
      updatedAt: '2026-12-22',
      boardDefId: 'board_motherboard_80x50',
      components,
      schematicWires: [],
      schematicJunctions: [],
      netLabels,
      perfboardWires: [],
      scopeProbes: makeDefaultProbes([
        { label: 'CLK', target: 'clk_z80:CLK' },
        { label: '/MREQ', target: 'cpu_z80:/MREQ' },
        { label: '/IORQ', target: 'cpu_z80:/IORQ' },
        { label: '/WR', target: 'cpu_z80:/WR' },
      ]),
      analyzerChannels: makeDefaultAnalyzer([
        { label: 'CLK', target: 'clk_z80:CLK' },
        { label: '/M1', target: 'cpu_z80:/M1' },
        { label: '/MREQ', target: 'cpu_z80:/MREQ' },
        { label: '/IORQ', target: 'cpu_z80:/IORQ' },
        { label: '/RD', target: 'cpu_z80:/RD' },
        { label: '/WR', target: 'cpu_z80:/WR' },
        { label: 'D0', target: 'cpu_z80:D0' },
        { label: 'D1', target: 'cpu_z80:D1' },
        { label: 'PA0', target: 'pio_z80:PA0' },
        { label: 'PA1', target: 'pio_z80:PA1' },
      ]),
    };
  })(),

  // ================= DEMO 6: Motorola MC68000 Počítač (MEM16 + 6821 PIA + 6850 ACIA) =================
  (() => {
    const components: ComponentInstance[] = [
      {
        instanceId: 'clk_68k',
        defId: 'clock_gen',
        designator: 'CLK1',
        schX: 2,
        schY: 2,
        schRotation: 0,
        boardX: 4,
        boardY: 5,
        boardRotation: 0,
        config: { freqHz: 15, enabled: true },
      },
      {
        instanceId: 'rst_68k',
        defId: 'push_button',
        designator: 'RST',
        schX: 2,
        schY: 6,
        schRotation: 0,
        boardX: 4,
        boardY: 11,
        boardRotation: 0,
        config: { pressed: false, activeLow: true },
      },
      {
        instanceId: 'gal_68k',
        defId: 'gal16v8',
        designator: 'GAL1',
        schX: 2,
        schY: 12,
        schRotation: 0,
        boardX: 14,
        boardY: 6,
        boardRotation: 0,
        config: {
          device: 'GAL16V8',
          equations: `// MC68000 Adresový dekodér (I1=/AS, I2=A16, I3=A17)
IO0 = I1 | I2 | I3
IO1 = I1 | !I2 | I3
IO2 = I1 | I2 | !I3`,
        },
      },
      {
        instanceId: 'cpu_68k',
        defId: 'mc68000',
        designator: 'CPU1',
        schX: 14,
        schY: 2,
        schRotation: 0,
        boardX: 26,
        boardY: 4,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'mem_68k',
        defId: 'mem_68k_16',
        designator: 'MEM1',
        schX: 30,
        schY: 2,
        schRotation: 0,
        boardX: 44,
        boardY: 5,
        boardRotation: 0,
        config: { hexImage: ROM_PRESET_68000 },
      },
      {
        instanceId: 'pia_68k',
        defId: 'pia_6821',
        designator: 'PIA1',
        schX: 14,
        schY: 28,
        schRotation: 0,
        boardX: 26,
        boardY: 36,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'acia_68k',
        defId: 'acia_6850',
        designator: 'ACIA1',
        schX: 30,
        schY: 28,
        schRotation: 0,
        boardX: 44,
        boardY: 36,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'bar_68k',
        defId: 'led_bar_8',
        designator: 'BAR1',
        schX: 44,
        schY: 28,
        schRotation: 0,
        boardX: 60,
        boardY: 36,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'hex_68k',
        defId: 'seven_seg_hex',
        designator: 'HEX1',
        schX: 44,
        schY: 38,
        schRotation: 0,
        boardX: 72,
        boardY: 36,
        boardRotation: 0,
        config: {},
      },
    ];

    const netLabels = buildPinNetLabels(components, {
      clk_68k: { CLK: 'CLK' },
      rst_68k: { OUT: '/RESET' },
      gal_68k: {
        I1: '/AS',
        I2: 'A16',
        I3: 'A17',
        IO0: '/MEM_CS',
        IO1: '/PIA_CS',
        IO2: '/ACIA_CS',
      },
      cpu_68k: {
        CLK: 'CLK',
        '/RESET': '/RESET',
        '/AS': '/AS',
        '/UDS': '/UDS',
        '/LDS': '/LDS',
        RWB: 'RWB',
        ...busBind('D', 'D', 16),
        ...busBind('A', 'A', 19, 1, 1),
      },
      mem_68k: {
        '/CS': '/MEM_CS',
        '/UDS': '/UDS',
        '/LDS': '/LDS',
        RWB: 'RWB',
        ...busBind('A', 'A', 15, 1, 1),
        ...busBind('D', 'D', 16),
      },
      pia_68k: {
        E: 'CLK',
        '/RES': '/RESET',
        '/CS': '/PIA_CS',
        RWB: 'RWB',
        RS0: 'A1',
        RS1: 'A2',
        ...busBind('D', 'D', 8),
        ...busBind('PA', 'PA', 8),
      },
      acia_68k: {
        E: 'CLK',
        '/CS': '/ACIA_CS',
        RWB: 'RWB',
        RS: 'A1',
        ...busBind('D', 'D', 8),
      },
      bar_68k: busBind('D', 'PA', 8),
      hex_68k: busBind('D', 'PA', 4),
    });

    return {
      id: 'demo-mc68000-computer',
      name: 'MC68000 16/32-bit Počítač (6821 PIA + 6850 ACIA)',
      description:
        '16/32bitový mikropočítač Motorola MC68000 s 16bitovou pamětí MEM16 (ROM+RAM), 6821 PIA ($010001), sériovým terminálem 6850 ACIA ($020003) a dekodérem GAL16V8.',
      author: 'LogiLab Bench',
      updatedAt: '2026-12-22',
      boardDefId: 'board_xl_100x65',
      components,
      schematicWires: [],
      schematicJunctions: [],
      netLabels,
      perfboardWires: [],
      scopeProbes: makeDefaultProbes([
        { label: 'CLK', target: 'clk_68k:CLK' },
        { label: '/AS', target: 'cpu_68k:/AS' },
        { label: '/UDS', target: 'cpu_68k:/UDS' },
        { label: '/LDS', target: 'cpu_68k:/LDS' },
      ]),
      analyzerChannels: makeDefaultAnalyzer([
        { label: 'CLK', target: 'clk_68k:CLK' },
        { label: '/AS', target: 'cpu_68k:/AS' },
        { label: 'R/W', target: 'cpu_68k:RWB' },
        { label: '/MEM', target: 'gal_68k:IO0' },
        { label: '/PIA', target: 'gal_68k:IO1' },
        { label: '/ACIA', target: 'gal_68k:IO2' },
        { label: 'PA0', target: 'pia_68k:PA0' },
        { label: 'PA1', target: 'pia_68k:PA1' },
      ]),
    };
  })(),

  // ================= DEMO 7: AMD Am188 Embedded PC (8255 PPI + 8251 USART) =================
  (() => {
    const components: ComponentInstance[] = [
      {
        instanceId: 'clk_188',
        defId: 'clock_gen',
        designator: 'CLK1',
        schX: 2,
        schY: 2,
        schRotation: 0,
        boardX: 4,
        boardY: 5,
        boardRotation: 0,
        config: { freqHz: 15, enabled: true },
      },
      {
        instanceId: 'rst_188',
        defId: 'push_button',
        designator: 'RST',
        schX: 2,
        schY: 6,
        schRotation: 0,
        boardX: 4,
        boardY: 11,
        boardRotation: 0,
        config: { pressed: false, activeLow: false },
      },
      {
        instanceId: 'gal_188',
        defId: 'gal16v8',
        designator: 'GAL1',
        schX: 2,
        schY: 12,
        schRotation: 0,
        boardX: 14,
        boardY: 6,
        boardRotation: 0,
        config: {
          device: 'GAL16V8',
          equations: `// AMD Am188 I/O Dekodér (I1=/PCS0, I2=A2)
IO0 = I1 | I2
IO1 = I1 | !I2`,
        },
      },
      {
        instanceId: 'cpu_188',
        defId: 'am188_cpu',
        designator: 'CPU1',
        schX: 14,
        schY: 2,
        schRotation: 0,
        boardX: 26,
        boardY: 4,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'rom_188',
        defId: 'rom_28c256',
        designator: 'ROM1',
        schX: 29,
        schY: 2,
        schRotation: 0,
        boardX: 44,
        boardY: 5,
        boardRotation: 0,
        config: {
          baseAddr: 0xf8000,
          fillByte: 0x90,
          hexImage: ROM_PRESET_AM188,
        },
      },
      {
        instanceId: 'ram_188',
        defId: 'ram_62256',
        designator: 'RAM1',
        schX: 42,
        schY: 2,
        schRotation: 0,
        boardX: 58,
        boardY: 5,
        boardRotation: 0,
        config: { baseAddr: 0x0000 },
      },
      {
        instanceId: 'ppi_188',
        defId: 'ppi_8255',
        designator: 'PPI1',
        schX: 14,
        schY: 25,
        schRotation: 0,
        boardX: 26,
        boardY: 35,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'uart_188',
        defId: 'usart_8251',
        designator: 'UART1',
        schX: 29,
        schY: 25,
        schRotation: 0,
        boardX: 44,
        boardY: 35,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'bar_188',
        defId: 'led_bar_8',
        designator: 'BAR1',
        schX: 42,
        schY: 25,
        schRotation: 0,
        boardX: 60,
        boardY: 35,
        boardRotation: 0,
        config: {},
      },
      {
        instanceId: 'hex_188',
        defId: 'seven_seg_hex',
        designator: 'HEX1',
        schX: 42,
        schY: 35,
        schRotation: 0,
        boardX: 72,
        boardY: 35,
        boardRotation: 0,
        config: {},
      },
    ];

    const netLabels = buildPinNetLabels(components, {
      clk_188: { CLK: 'CLK' },
      rst_188: { OUT: 'RES' },
      gal_188: {
        I1: '/PCS0',
        I2: 'A2',
        IO0: '/PPI_CS',
        IO1: '/UART_CS',
      },
      cpu_188: {
        CLK: 'CLK',
        RES: 'RES',
        IO_M: 'IO_M',
        '/RD': '/RD',
        '/WR': '/WR',
        '/UCS': '/UCS',
        '/LCS': '/LCS',
        '/PCS0': '/PCS0',
        ...busBind('D', 'D', 8),
        ...busBind('A', 'A', 20),
      },
      rom_188: {
        '/CE': '/UCS',
        '/OE': '/RD',
        ...busBind('A', 'A', 15),
        ...busBind('D', 'D', 8),
      },
      ram_188: {
        '/CE': '/LCS',
        '/OE': '/RD',
        '/WE': '/WR',
        ...busBind('A', 'A', 15),
        ...busBind('D', 'D', 8),
      },
      ppi_188: {
        '/CS': '/PPI_CS',
        '/RD': '/RD',
        '/WR': '/WR',
        RES: 'RES',
        A0: 'A0',
        A1: 'A1',
        ...busBind('D', 'D', 8),
        ...busBind('PA', 'PA', 8),
      },
      uart_188: {
        CLK: 'CLK',
        '/CS': '/UART_CS',
        '/RD': '/RD',
        '/WR': '/WR',
        C_D: 'A0',
        RES: 'RES',
        ...busBind('D', 'D', 8),
      },
      bar_188: busBind('D', 'PA', 8),
      hex_188: busBind('D', 'PA', 4),
    });

    return {
      id: 'demo-am188-pc',
      name: 'AMD Am188 Embedded PC (8255 PPI + 8251 USART)',
      description:
        '16bitový x86 mikropočítač s AMD Am188 (8bit externí sběrnice, vestavěné /UCS, /LCS, /PCS0), 32KB BIOS ROM ($F8000), 32KB RAM ($00000), i8255A PPI a sériovým terminálem i8251A USART.',
      author: 'LogiLab Bench',
      updatedAt: '2026-12-22',
      boardDefId: 'board_xl_100x65',
      components,
      schematicWires: [],
      schematicJunctions: [],
      netLabels,
      perfboardWires: [],
      scopeProbes: makeDefaultProbes([
        { label: 'CLK', target: 'clk_188:CLK' },
        { label: '/UCS', target: 'cpu_188:/UCS' },
        { label: '/PCS0', target: 'cpu_188:/PCS0' },
        { label: '/WR', target: 'cpu_188:/WR' },
      ]),
      analyzerChannels: makeDefaultAnalyzer([
        { label: 'CLK', target: 'clk_188:CLK' },
        { label: 'IO/M', target: 'cpu_188:IO_M' },
        { label: '/RD', target: 'cpu_188:/RD' },
        { label: '/WR', target: 'cpu_188:/WR' },
        { label: '/UCS', target: 'cpu_188:/UCS' },
        { label: '/PCS0', target: 'cpu_188:/PCS0' },
        { label: 'PA0', target: 'ppi_188:PA0' },
        { label: 'PA1', target: 'ppi_188:PA1' },
      ]),
    };
  })(),
];

export function createBlankProject(): CircuitProject {
  return {
    id: `proj-${Date.now()}`,
    name: 'Nový obvod',
    description: 'Prázdné schéma a prototypová deska 30×30 (2,54 mm).',
    author: 'Uživatel',
    updatedAt: new Date().toISOString().slice(0, 10),
    components: [],
    schematicWires: [],
    schematicJunctions: [],
    netLabels: [],
    perfboardWires: [],
    scopeProbes: makeDefaultProbes([]),
    analyzerChannels: makeDefaultAnalyzer([]),
  };
}
