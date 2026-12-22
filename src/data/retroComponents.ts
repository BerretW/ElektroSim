import { ComponentDefinition, PinDefinition, PinDirection } from '../types/circuit';

const GRID = 20;

interface PinSpec {
  id: string;
  name: string;
  dir: PinDirection;
}

function makeIcChip(opts: {
  id: string;
  chipKey: string;
  name: string;
  shortName: string;
  category: 'retro_cpu' | 'retro_periph';
  packageName: string;
  designatorPrefix: string;
  description: string;
  accentColor: string;
  bodyWidth?: number;
  leftPins: PinSpec[];
  rightPins: PinSpec[];
  defaultConfig?: Record<string, unknown>;
}): ComponentDefinition {
  const maxSide = Math.max(opts.leftPins.length, opts.rightPins.length);
  const schW = opts.bodyWidth ?? 8;
  const schH = Math.max(6, maxSide + 2);
  const pins: PinDefinition[] = [];

  const holeSpanWidth = opts.category === 'retro_cpu' ? 6 : 4;
  const perSideHoles = Math.max(opts.leftPins.length, opts.rightPins.length);

  opts.leftPins.forEach((p, idx) => {
    pins.push({
      id: p.id,
      number: idx + 1,
      name: p.name,
      direction: p.dir,
      schX: 0,
      schY: idx + 1,
      side: 'left',
      holeX: 0,
      holeY: idx,
    });
  });

  opts.rightPins.forEach((p, idx) => {
    pins.push({
      id: p.id,
      number: opts.leftPins.length + idx + 1,
      name: p.name,
      direction: p.dir,
      schX: schW,
      schY: idx + 1,
      side: 'right',
      holeX: holeSpanWidth,
      holeY: opts.rightPins.length - 1 - idx,
    });
  });

  const bodyX = 10;
  const bodyW = schW * GRID - 20;
  const bodyH = schH * GRID - 8;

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
      accentColor: opts.accentColor,
      primitives: [
        {
          type: 'rect',
          x: bodyX,
          y: 4,
          w: bodyW,
          h: bodyH,
          fill: '#0E1525',
          stroke: opts.accentColor,
          strokeWidth: 1.6,
          rx: 4,
        },
        {
          type: 'text',
          x: (schW * GRID) / 2,
          y: 19,
          text: opts.shortName,
          size: 11,
          fill: '#F1F5F9',
          anchor: 'middle',
          weight: 'bold',
        },
        {
          type: 'text',
          x: (schW * GRID) / 2,
          y: 31,
          text: opts.packageName,
          size: 8,
          fill: opts.accentColor,
          anchor: 'middle',
        },
      ],
    },
    perfboardVisual: {
      widthHoles: holeSpanWidth,
      heightHoles: Math.max(1, perSideHoles - 1),
      bodyStyle: 'dip',
      bodyColor: '#161B26',
      silkLabel: opts.shortName,
      accentColor: opts.accentColor,
      notchSide: 'top',
    },
    behavior: {
      kind: 'script',
      defaultConfig: opts.defaultConfig,
      script: `return ctx.retro.step('${opts.chipKey}', inputs, state, config, ctx);`,
    },
  };
}

function busPins(prefix: string, count: number, dir: PinDirection, start = 0): PinSpec[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}${start + i}`,
    name: `${prefix}${start + i}`,
    dir,
  }));
}

// ==================== VERIFIED READY-TO-RUN ROM PRESETS ====================
export const ROM_PRESET_65C02 = `// W65C02S Mikropočítač: 6522 VIA ($4000) + 6551 ACIA ($6000) + RAM ($0000)
// Init SP, VIA DDRA/DDRB=$FF, tisk "65C02 OK!", čítač na LED/HEX + echo UART
8000: A2 FF 9A A9 FF 8D 03 40 8D 02 40
800B: A2 00 BD 40 80 F0 07 8D 00 60 E8 4C 0D 80
8019: A9 00 85 00 E6 00 A5 00 8D 01 40 8D 00 40
8027: AD 01 60 29 08 F0 09 AD 00 60 8D 00 60 8D 01 40
8037: 4C 1D 80
8040: 36 35 43 30 32 20 4F 4B 21 0D 0A 00
// Reset Vector -> $8000
FFFC: 00 80`;

export const ROM_PRESET_Z80 = `// Z80 SBC: Z80 PIO (port $00/$02) + Z80 SIO (port $04/$05) + RAM ($8000)
// Init SP, PIO Mode 0 Out, tisk "Z80 SBC OK!", čítač na LED/HEX + echo SIO
0000: 31 FF 8F 3E 0F D3 02
0007: 21 30 00 7E B7 CA 15 00 D3 04 23 C3 0A 00
0015: 06 00 04 78 32 00 80 D3 00 DB 05 E6 01 CA 17 00
0025: DB 04 D3 04 C3 17 00
0030: 5A 38 30 20 53 42 43 20 4F 4B 21 0D 0A 00`;

export const ROM_PRESET_68000 = `// MC68000 Počítač: MEM16 ($000000) + 6821 PIA ($010001) + 6850 ACIA ($020003)
// Vektory: SSP=$0000FF00, PC=$00000010
0000: 0000 FF00 0000 0010
0010: 207C 0001 0001 10BC 00FF 117C 0004 0002
0020: 227C 0000 0060 247C 0002 0003 1019 6704 1480 60F8
0034: 7000 5200 1080 13C0 0000 8000 60F4
0060: 4D 36 38 30 30 30 20 4F 4B 21 0D 0A 00 00`;

export const ROM_PRESET_AM188 = `// AMD Am188 PC: 8255 PPI (port 00h/03h) + 8251 USART (port 04h/05h)
// Reset vector F000:FFF0 ($FFFF0) -> JMP F000:8000 ($F8000)
F8000: B0 80 E6 03 BE 30 80 AC 08 C0 74 04 E6 04 EB F7
F8010: B3 00 FE C3 88 D8 E6 00 E4 05 24 02 74 F4 E4 04 E6 04 EB EE
F8030: 41 4D 31 38 38 20 50 43 20 4F 4B 21 0D 0A 00
FFFF0: EA 00 80 00 F0`;

export const ROM_PRESET_LIST = [
  { id: '65c02', label: '65C02 SBC (VIA + ACIA)', baseAddr: 0x8000, hexImage: ROM_PRESET_65C02 },
  { id: 'z80', label: 'Z80 / Z180 SBC (PIO + SIO)', baseAddr: 0x0000, hexImage: ROM_PRESET_Z80 },
  { id: '68000', label: 'MC68000 (PIA + ACIA)', baseAddr: 0x0000, hexImage: ROM_PRESET_68000 },
  { id: 'am188', label: 'AM188 PC (8255 + 8251)', baseAddr: 0xf8000, hexImage: ROM_PRESET_AM188 },
];

export const RETRO_COMPONENTS: ComponentDefinition[] = [
  // ===================== CPUs =====================
  makeIcChip({
    id: 'w65c02s',
    chipKey: 'w65c02s',
    name: 'W65C02S — 8-bit CMOS Mikroprocesor',
    shortName: '65C02',
    category: 'retro_cpu',
    packageName: 'DIP-40',
    designatorPrefix: 'CPU',
    description:
      'Plný cyklově řízený emulátor WDC 65C02S (16bit adresová, 8bit datová sběrnice, PHI2, R/W, /RES, /IRQ, /NMI, SYNC). Bootuje z vektoru $FFFC/$FFFD.',
    accentColor: '#38BDF8',
    bodyWidth: 9,
    leftPins: [
      { id: 'PHI2', name: 'PHI2', dir: 'in' },
      { id: '/RES', name: '/RES', dir: 'in' },
      { id: '/IRQ', name: '/IRQ', dir: 'in' },
      { id: '/NMI', name: '/NMI', dir: 'in' },
      { id: 'RWB', name: 'R/W', dir: 'out' },
      { id: 'SYNC', name: 'SYNC', dir: 'out' },
      ...busPins('D', 8, 'io'),
    ],
    rightPins: busPins('A', 16, 'out'),
  }),

  makeIcChip({
    id: 'z80_cpu',
    chipKey: 'z80',
    name: 'Zilog Z80A — 8-bit Mikroprocesor',
    shortName: 'Z80',
    category: 'retro_cpu',
    packageName: 'DIP-40',
    designatorPrefix: 'CPU',
    description:
      'Plný emulátor Zilog Z80A (AF/BC/DE/HL, IX/IY, CB/ED/DD/FD instrukce, oddělený /MREQ a /IORQ, /RD, /WR, /M1, /INT, /NMI). Bootuje od $0000.',
    accentColor: '#A855F7',
    bodyWidth: 9,
    leftPins: [
      { id: 'CLK', name: 'CLK', dir: 'in' },
      { id: '/RESET', name: '/RESET', dir: 'in' },
      { id: '/INT', name: '/INT', dir: 'in' },
      { id: '/NMI', name: '/NMI', dir: 'in' },
      { id: '/MREQ', name: '/MREQ', dir: 'out' },
      { id: '/IORQ', name: '/IORQ', dir: 'out' },
      { id: '/RD', name: '/RD', dir: 'out' },
      { id: '/WR', name: '/WR', dir: 'out' },
      { id: '/M1', name: '/M1', dir: 'out' },
      { id: '/HALT', name: '/HALT', dir: 'out' },
      ...busPins('D', 8, 'io'),
    ],
    rightPins: busPins('A', 16, 'out'),
  }),

  makeIcChip({
    id: 'z180_cpu',
    chipKey: 'z180',
    name: 'Zilog Z80180 (Z180) — 20-bit MMU + ASCI0 CPU',
    shortName: 'Z180',
    category: 'retro_cpu',
    packageName: 'PLCC-68',
    designatorPrefix: 'CPU',
    description:
      'Rozšířený Z80180/HD64180 s 20bit adresovou sběrnicí (MMU CBR/BBR/CBAR), instrukcemi MLT/IN0/OUT0/TST a integrovaným sériovým portem ASCI0.',
    accentColor: '#C084FC',
    bodyWidth: 10,
    leftPins: [
      { id: 'CLK', name: 'CLK', dir: 'in' },
      { id: '/RESET', name: '/RESET', dir: 'in' },
      { id: '/INT0', name: '/INT0', dir: 'in' },
      { id: '/NMI', name: '/NMI', dir: 'in' },
      { id: '/MREQ', name: '/MREQ', dir: 'out' },
      { id: '/IORQ', name: '/IORQ', dir: 'out' },
      { id: '/RD', name: '/RD', dir: 'out' },
      { id: '/WR', name: '/WR', dir: 'out' },
      { id: '/M1', name: '/M1', dir: 'out' },
      { id: '/HALT', name: '/HALT', dir: 'out' },
      { id: 'TXA0', name: 'TXA0', dir: 'out' },
      { id: 'RXA0', name: 'RXA0', dir: 'in' },
      ...busPins('D', 8, 'io'),
    ],
    rightPins: busPins('A', 20, 'out'),
  }),

  makeIcChip({
    id: 'mc68000',
    chipKey: 'mc68000',
    name: 'Motorola MC68000 — 16/32-bit Mikroprocesor',
    shortName: 'MC68000',
    category: 'retro_cpu',
    packageName: 'DIP-64',
    designatorPrefix: 'CPU',
    description:
      '16/32bitový procesor Motorola 68000 (D0–D7, A0–A7, 16bit datová sběrnice D0–D15, A1–A19, /AS, /UDS, /LDS, R/W, /DTACK). Bootuje ze SSP/PC vektorů $000000/$000004.',
    accentColor: '#F59E0B',
    bodyWidth: 10,
    leftPins: [
      { id: 'CLK', name: 'CLK', dir: 'in' },
      { id: '/RESET', name: '/RESET', dir: 'in' },
      { id: '/DTACK', name: '/DTACK', dir: 'in' },
      { id: '/AS', name: '/AS', dir: 'out' },
      { id: '/UDS', name: '/UDS', dir: 'out' },
      { id: '/LDS', name: '/LDS', dir: 'out' },
      { id: 'RWB', name: 'R/W', dir: 'out' },
      ...busPins('D', 16, 'io'),
    ],
    rightPins: busPins('A', 19, 'out', 1),
  }),

  makeIcChip({
    id: 'am188_cpu',
    chipKey: 'am188',
    name: 'AMD Am188 (80188) — 16-bit x86 / 8-bit Bus',
    shortName: 'AM188',
    category: 'retro_cpu',
    packageName: 'PLCC-68',
    designatorPrefix: 'CPU',
    description:
      'Embedded x86-188 mikroprocesor (AX–DX, SI/DI, CS/DS/SS/ES, 20bit adresy A0–A19, 8bit datová sběrnice D0–D7, IO/M, vestavěné /UCS, /LCS, /PCS0). Bootuje z F000:FFF0.',
    accentColor: '#10B981',
    bodyWidth: 10,
    leftPins: [
      { id: 'CLK', name: 'CLK', dir: 'in' },
      { id: 'RES', name: 'RES', dir: 'in' },
      { id: 'IO_M', name: 'IO/M', dir: 'out' },
      { id: '/RD', name: '/RD', dir: 'out' },
      { id: '/WR', name: '/WR', dir: 'out' },
      { id: '/UCS', name: '/UCS', dir: 'out' },
      { id: '/LCS', name: '/LCS', dir: 'out' },
      { id: '/PCS0', name: '/PCS0', dir: 'out' },
      ...busPins('D', 8, 'io'),
    ],
    rightPins: busPins('A', 20, 'out'),
  }),

  // ===================== MEMORIES =====================
  makeIcChip({
    id: 'rom_28c256',
    chipKey: 'rom_28c256',
    name: '28C256 — 32KB×8 EEPROM / EPROM',
    shortName: 'ROM 32K',
    category: 'retro_periph',
    packageName: 'DIP-28',
    designatorPrefix: 'ROM',
    description:
      '32KB paralelní paměť ROM/EEPROM (A0–A14, D0–D7, /CE, /OE). Obsahuje vestavěný HEX editor a připravené programy pro 65C02, Z80, Z180 i Am188.',
    accentColor: '#F59E0B',
    bodyWidth: 8,
    leftPins: [
      { id: '/CE', name: '/CE', dir: 'in' },
      { id: '/OE', name: '/OE', dir: 'in' },
      ...busPins('A', 15, 'in'),
    ],
    rightPins: busPins('D', 8, 'out'),
    defaultConfig: {
      baseAddr: 0x8000,
      fillByte: 0xea,
      hexImage: ROM_PRESET_65C02,
    },
  }),

  makeIcChip({
    id: 'ram_62256',
    chipKey: 'ram_62256',
    name: 'HM62256 — 32KB×8 Statická RAM',
    shortName: 'RAM 32K',
    category: 'retro_periph',
    packageName: 'DIP-28',
    designatorPrefix: 'RAM',
    description:
      '32KB statická paměť SRAM (A0–A14, D0–D7, /CE, /OE, /WE). Živý výpis obsahu paměti v inspektoru.',
    accentColor: '#06B6D4',
    bodyWidth: 8,
    leftPins: [
      { id: '/CE', name: '/CE', dir: 'in' },
      { id: '/OE', name: '/OE', dir: 'in' },
      { id: '/WE', name: '/WE', dir: 'in' },
      ...busPins('A', 15, 'in'),
    ],
    rightPins: busPins('D', 8, 'io'),
    defaultConfig: { baseAddr: 0x0000 },
  }),

  makeIcChip({
    id: 'mem_68k_16',
    chipKey: 'mem_68k_16',
    name: 'MEM16 — 64KB×16 ROM+RAM pro MC68000',
    shortName: 'MEM16 64K',
    category: 'retro_periph',
    packageName: 'DIP-40',
    designatorPrefix: 'MEM',
    description:
      '16bitová paměť Big-Endian pro MC68000 ($0000–$7FFF ROM s HEX editorem, $8000–$FFFF SRAM) s podporou /UDS, /LDS a R/W.',
    accentColor: '#F59E0B',
    bodyWidth: 9,
    leftPins: [
      { id: '/CS', name: '/CS', dir: 'in' },
      { id: '/UDS', name: '/UDS', dir: 'in' },
      { id: '/LDS', name: '/LDS', dir: 'in' },
      { id: 'RWB', name: 'R/W', dir: 'in' },
      ...busPins('A', 15, 'in', 1),
    ],
    rightPins: busPins('D', 16, 'io'),
    defaultConfig: {
      hexImage: ROM_PRESET_68000,
    },
  }),

  // ===================== 6502 PERIPHERALS =====================
  makeIcChip({
    id: 'via_6522',
    chipKey: 'via_6522',
    name: 'W65C22 — VIA (Versatile Interface Adapter)',
    shortName: '6522 VIA',
    category: 'retro_periph',
    packageName: 'DIP-40',
    designatorPrefix: 'VIA',
    description:
      'Klasický paralelní I/O a časovačový obvod pro 65C02: dva obousměrné 8bit porty PA0–PA7 a PB0–PB7 (DDRA/DDRB), 16bit čítače T1/T2 a /IRQ.',
    accentColor: '#38BDF8',
    bodyWidth: 9,
    leftPins: [
      { id: 'PHI2', name: 'PHI2', dir: 'in' },
      { id: '/RES', name: '/RES', dir: 'in' },
      { id: 'CS1', name: 'CS1', dir: 'in' },
      { id: '/CS2', name: '/CS2', dir: 'in' },
      { id: 'RWB', name: 'R/W', dir: 'in' },
      { id: '/IRQ', name: '/IRQ', dir: 'out' },
      ...busPins('RS', 4, 'in'),
      ...busPins('D', 8, 'io'),
    ],
    rightPins: [...busPins('PA', 8, 'io'), ...busPins('PB', 8, 'io')],
  }),

  makeIcChip({
    id: 'acia_6551',
    chipKey: 'acia_6551',
    name: 'W65C51 — ACIA (UART Sériový terminál)',
    shortName: '6551 ACIA',
    category: 'retro_periph',
    packageName: 'DIP-28',
    designatorPrefix: 'ACIA',
    description:
      'Sériový UART pro 65C02 (RS0–RS1: Data/Status/Cmd/Ctrl, /IRQ). Obsahuje živý sériový terminál (TX výstup + RX klávesnice) v inspektoru!',
    accentColor: '#22D3EE',
    bodyWidth: 8,
    leftPins: [
      { id: 'PHI2', name: 'PHI2', dir: 'in' },
      { id: '/RES', name: '/RES', dir: 'in' },
      { id: 'CS0', name: 'CS0', dir: 'in' },
      { id: '/CS1', name: '/CS1', dir: 'in' },
      { id: 'RWB', name: 'R/W', dir: 'in' },
      { id: 'RS0', name: 'RS0', dir: 'in' },
      { id: 'RS1', name: 'RS1', dir: 'in' },
      { id: '/IRQ', name: '/IRQ', dir: 'out' },
    ],
    rightPins: [
      ...busPins('D', 8, 'io'),
      { id: 'TXD', name: 'TXD', dir: 'out' },
      { id: 'RXD', name: 'RXD', dir: 'in' },
    ],
  }),

  // ===================== Z80 / Z180 PERIPHERALS =====================
  makeIcChip({
    id: 'z80_pio',
    chipKey: 'z80_pio',
    name: 'Z8420 — Z80 PIO (Parallel I/O)',
    shortName: 'Z80 PIO',
    category: 'retro_periph',
    packageName: 'DIP-40',
    designatorPrefix: 'PIO',
    description:
      'Paralelní I/O obvod Z80 (Mode 0 výstup, Mode 1 vstup, Mode 3 bitový) se dvěma 8bitovými porty PA0–PA7 a PB0–PB7.',
    accentColor: '#A855F7',
    bodyWidth: 9,
    leftPins: [
      { id: 'CLK', name: 'CLK', dir: 'in' },
      { id: '/CE', name: '/CE', dir: 'in' },
      { id: '/IORQ', name: '/IORQ', dir: 'in' },
      { id: '/RD', name: '/RD', dir: 'in' },
      { id: '/WR', name: '/WR', dir: 'in' },
      { id: 'B_A', name: 'B/A', dir: 'in' },
      { id: 'C_D', name: 'C/D', dir: 'in' },
      { id: '/INT', name: '/INT', dir: 'out' },
      ...busPins('D', 8, 'io'),
    ],
    rightPins: [...busPins('PA', 8, 'io'), ...busPins('PB', 8, 'io')],
  }),

  makeIcChip({
    id: 'z80_sio',
    chipKey: 'z80_sio',
    name: 'Z8440 — Z80 SIO (Serial I/O Terminál)',
    shortName: 'Z80 SIO',
    category: 'retro_periph',
    packageName: 'DIP-40',
    designatorPrefix: 'SIO',
    description:
      'Sériový kontrolér Z80 SIO s živým terminálem v inspektoru (C/D=0 Data, C/D=1 Status RR0: TX ready bit 2, RX ready bit 0).',
    accentColor: '#C084FC',
    bodyWidth: 8,
    leftPins: [
      { id: 'CLK', name: 'CLK', dir: 'in' },
      { id: '/CE', name: '/CE', dir: 'in' },
      { id: '/IORQ', name: '/IORQ', dir: 'in' },
      { id: '/RD', name: '/RD', dir: 'in' },
      { id: '/WR', name: '/WR', dir: 'in' },
      { id: 'B_A', name: 'B/A', dir: 'in' },
      { id: 'C_D', name: 'C/D', dir: 'in' },
      { id: '/INT', name: '/INT', dir: 'out' },
    ],
    rightPins: [
      ...busPins('D', 8, 'io'),
      { id: 'TXDA', name: 'TXDA', dir: 'out' },
      { id: 'RXDA', name: 'RXDA', dir: 'in' },
    ],
  }),

  makeIcChip({
    id: 'z80_ctc',
    chipKey: 'z80_ctc',
    name: 'Z8430 — Z80 CTC (4-kanálový Čítač/Časovač)',
    shortName: 'Z80 CTC',
    category: 'retro_periph',
    packageName: 'DIP-28',
    designatorPrefix: 'CTC',
    description:
      '4kanálový programovatelný čítač/časovač pro Z80/Z180 s impulsními výstupy ZC0–ZC2 a přerušením /INT.',
    accentColor: '#A855F7',
    bodyWidth: 8,
    leftPins: [
      { id: 'CLK', name: 'CLK', dir: 'in' },
      { id: '/CE', name: '/CE', dir: 'in' },
      { id: '/IORQ', name: '/IORQ', dir: 'in' },
      { id: '/RD', name: '/RD', dir: 'in' },
      { id: '/WR', name: '/WR', dir: 'in' },
      { id: 'CS0', name: 'CS0', dir: 'in' },
      { id: 'CS1', name: 'CS1', dir: 'in' },
      { id: '/INT', name: '/INT', dir: 'out' },
    ],
    rightPins: [
      ...busPins('D', 8, 'io'),
      { id: 'ZC0', name: 'ZC0', dir: 'out' },
      { id: 'ZC1', name: 'ZC1', dir: 'out' },
      { id: 'ZC2', name: 'ZC2', dir: 'out' },
    ],
  }),

  // ===================== 68000 PERIPHERALS =====================
  makeIcChip({
    id: 'pia_6821',
    chipKey: 'pia_6821',
    name: 'MC6821 — PIA (Peripheral Interface Adapter)',
    shortName: '6821 PIA',
    category: 'retro_periph',
    packageName: 'DIP-40',
    designatorPrefix: 'PIA',
    description:
      'Motorola 6821 PIA pro MC68000/6800: dva 8bit porty PA0–PA7 a PB0–PB7 s DDRA/DDRB a řídicími registry CRA/CRB.',
    accentColor: '#F59E0B',
    bodyWidth: 9,
    leftPins: [
      { id: 'E', name: 'E', dir: 'in' },
      { id: '/RES', name: '/RES', dir: 'in' },
      { id: '/CS', name: '/CS', dir: 'in' },
      { id: 'RWB', name: 'R/W', dir: 'in' },
      { id: 'RS0', name: 'RS0', dir: 'in' },
      { id: 'RS1', name: 'RS1', dir: 'in' },
      { id: '/IRQ', name: '/IRQ', dir: 'out' },
      ...busPins('D', 8, 'io'),
    ],
    rightPins: [...busPins('PA', 8, 'io'), ...busPins('PB', 8, 'io')],
  }),

  makeIcChip({
    id: 'acia_6850',
    chipKey: 'acia_6850',
    name: 'MC6850 — ACIA (68000 Sériový UART)',
    shortName: '6850 ACIA',
    category: 'retro_periph',
    packageName: 'DIP-24',
    designatorPrefix: 'ACIA',
    description:
      'Sériový UART Motorola 6850 (RS=0 Status/Control, RS=1 TX/RX Data) s živým terminálem v inspektoru.',
    accentColor: '#FB923C',
    bodyWidth: 8,
    leftPins: [
      { id: 'E', name: 'E', dir: 'in' },
      { id: '/CS', name: '/CS', dir: 'in' },
      { id: 'RWB', name: 'R/W', dir: 'in' },
      { id: 'RS', name: 'RS', dir: 'in' },
      { id: '/IRQ', name: '/IRQ', dir: 'out' },
    ],
    rightPins: [
      ...busPins('D', 8, 'io'),
      { id: 'TXD', name: 'TXD', dir: 'out' },
      { id: 'RXD', name: 'RXD', dir: 'in' },
    ],
  }),

  // ===================== AM188 / x86 PERIPHERALS =====================
  makeIcChip({
    id: 'ppi_8255',
    chipKey: 'ppi_8255',
    name: 'i8255A — PPI (Programmable Peripheral Interface)',
    shortName: '8255 PPI',
    category: 'retro_periph',
    packageName: 'DIP-40',
    designatorPrefix: 'PPI',
    description:
      'Klasický paralelní I/O obvod Intel 8255A pro Am188/x86/Z80: tři 8bit porty PA, PB, PC (Mode 0 + BSR bit set/reset).',
    accentColor: '#10B981',
    bodyWidth: 9,
    leftPins: [
      { id: '/CS', name: '/CS', dir: 'in' },
      { id: '/RD', name: '/RD', dir: 'in' },
      { id: '/WR', name: '/WR', dir: 'in' },
      { id: 'RES', name: 'RES', dir: 'in' },
      { id: 'A0', name: 'A0', dir: 'in' },
      { id: 'A1', name: 'A1', dir: 'in' },
      ...busPins('D', 8, 'io'),
    ],
    rightPins: [...busPins('PA', 8, 'io'), ...busPins('PB', 8, 'io'), ...busPins('PC', 8, 'io')],
  }),

  makeIcChip({
    id: 'usart_8251',
    chipKey: 'usart_8251',
    name: 'i8251A — USART (x86/Am188 Sériový terminál)',
    shortName: '8251 USART',
    category: 'retro_periph',
    packageName: 'DIP-28',
    designatorPrefix: 'UART',
    description:
      'Sériový obvod Intel 8251A pro Am188/8088 (C/D=0 Data, C/D=1 Status/Control) s živým sériovým terminálem v inspektoru.',
    accentColor: '#34D399',
    bodyWidth: 8,
    leftPins: [
      { id: 'CLK', name: 'CLK', dir: 'in' },
      { id: '/CS', name: '/CS', dir: 'in' },
      { id: '/RD', name: '/RD', dir: 'in' },
      { id: '/WR', name: '/WR', dir: 'in' },
      { id: 'C_D', name: 'C/D', dir: 'in' },
      { id: 'RES', name: 'RES', dir: 'in' },
    ],
    rightPins: [
      ...busPins('D', 8, 'io'),
      { id: 'TXD', name: 'TXD', dir: 'out' },
      { id: 'RXD', name: 'RXD', dir: 'in' },
    ],
  }),
];
