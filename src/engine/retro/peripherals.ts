import { LogicLevel } from '../../types/circuit';
import {
  MemoryDebugState,
  RetroStepContext,
  UartDebugState,
  formatRamPreview,
  hex,
  isActiveLow,
  isActiveLowOrFloat,
  isHigh,
  parseHexImage,
  readBus,
  writeBus,
} from './busHelpers';

function appendTxChar(log: string, byte: number): string {
  const b = byte & 0xff;
  const ch = b === 13 ? '' : b === 10 ? '\n' : b === 9 ? '  ' : b >= 32 && b < 127 ? String.fromCharCode(b) : '';
  return (log + ch).slice(-1600);
}

function ingestRxConfig(
  state: Record<string, unknown>,
  config: Record<string, unknown>,
  rxQueue: number[],
): void {
  const seq = Number(config._rxSeq ?? 0);
  if (seq && seq !== Number(state._lastRxSeq ?? 0)) {
    state._lastRxSeq = seq;
    const payload = String(config._rxPayload ?? '');
    for (let i = 0; i < payload.length; i++) {
      rxQueue.push(payload.charCodeAt(i) & 0xff);
    }
  }
}

// ==================== 1. 28C256 32KB×8 ROM ====================
export function stepRom28C256(
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
  config: Record<string, unknown>,
): Record<string, LogicLevel> {
  const hexImage = String(config.hexImage ?? '');
  const baseAddr = Number(config.baseAddr ?? 0x8000);
  const fillByte = Number(config.fillByte ?? 0xea);
  const cacheKey = `${baseAddr}|${fillByte}|${hexImage}`;
  if (state._romKey !== cacheKey || !(state._romData instanceof Uint8Array)) {
    state._romData = parseHexImage(hexImage, 32768, baseAddr, fillByte);
    state._romKey = cacheKey;
  }
  const mem = state._romData as Uint8Array;
  const out: Record<string, LogicLevel> = {};

  const ce = isActiveLow(inputs, '/CE');
  const oe = isActiveLowOrFloat(inputs, '/OE');
  if (ce && oe) {
    const addr = readBus(inputs, 'A', 15) & 0x7fff;
    const data = mem[addr];
    writeBus(out, 'D', 8, data);
    state._lastAddr = addr;
    state._lastData = data;
    state._lastOp = 'READ';
  } else {
    state._lastOp = 'IDLE';
  }

  const dbg: MemoryDebugState = {
    chip: '28C256 ROM (32KB)',
    kind: 'rom',
    lastAddr: `$${hex(baseAddr + Number(state._lastAddr ?? 0), 4)}`,
    lastData: `$${hex(Number(state._lastData ?? 0), 2)}`,
    lastOp: (state._lastOp as 'IDLE' | 'READ' | 'WRITE') ?? 'IDLE',
    previewLines: formatRamPreview(mem, baseAddr, 8),
  };
  state._memDebug = dbg;
  return out;
}

// ==================== 2. 62256 32KB×8 SRAM ====================
export function stepRam62256(
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
  config: Record<string, unknown>,
  ctx: RetroStepContext,
): Record<string, LogicLevel> {
  if (!(state._ramData instanceof Uint8Array)) {
    state._ramData = new Uint8Array(32768);
  }
  const mem = state._ramData as Uint8Array;
  const baseAddr = Number(config.baseAddr ?? 0x0000);
  const out: Record<string, LogicLevel> = {};

  const ce = isActiveLow(inputs, '/CE');
  const we = isActiveLow(inputs, '/WE');
  const oe = isActiveLowOrFloat(inputs, '/OE');
  const addr = readBus(inputs, 'A', 15) & 0x7fff;

  if (ce && we) {
    // Real HM62256: /WE overrides /OE (outputs strictly Hi-Z during write)
    if (ctx.pass >= 4) {
      const val = readBus(inputs, 'D', 8);
      mem[addr] = val;
      state._lastAddr = addr;
      state._lastData = val;
      state._lastOp = 'WRITE';
    }
  } else if (ce && oe) {
    const val = mem[addr];
    writeBus(out, 'D', 8, val);
    state._lastAddr = addr;
    state._lastData = val;
    state._lastOp = 'READ';
  } else {
    state._lastOp = 'IDLE';
  }

  const dbg: MemoryDebugState = {
    chip: '62256 SRAM (32KB)',
    kind: 'ram',
    lastAddr: `$${hex(baseAddr + Number(state._lastAddr ?? 0), 4)}`,
    lastData: `$${hex(Number(state._lastData ?? 0), 2)}`,
    lastOp: (state._lastOp as 'IDLE' | 'READ' | 'WRITE') ?? 'IDLE',
    previewLines: formatRamPreview(mem, baseAddr, 8),
  };
  state._memDebug = dbg;
  return out;
}

// ==================== 3. MEM16 64KB×16 ROM+RAM (for MC68000) ====================
export function stepMem16(
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
  config: Record<string, unknown>,
  ctx: RetroStepContext,
): Record<string, LogicLevel> {
  const hexImage = String(config.hexImage ?? '');
  const cacheKey = hexImage;
  if (state._romKey !== cacheKey || !(state._romData instanceof Uint8Array)) {
    state._romData = parseHexImage(hexImage, 32768, 0x0000, 0x4e); // 32KB ROM ($0000..$7FFF)
    state._romKey = cacheKey;
  }
  if (!(state._ramData instanceof Uint8Array)) {
    state._ramData = new Uint8Array(32768); // 32KB RAM ($8000..$FFFF)
  }
  const rom = state._romData as Uint8Array;
  const ram = state._ramData as Uint8Array;
  const out: Record<string, LogicLevel> = {};

  const cs = isActiveLow(inputs, '/CS');
  const uds = isActiveLow(inputs, '/UDS');
  const lds = isActiveLow(inputs, '/LDS');
  const isRead = inputs.RWB !== '0';

  if (cs && (uds || lds)) {
    const wordAddr = readBus(inputs, 'A', 15, 1); // A1..A15 -> 32K words = 64KB
    const byteAddr = (wordAddr << 1) & 0xfffe;
    const isRam = byteAddr >= 0x8000;
    const off = byteAddr & 0x7ffe;

    if (isRead) {
      const hi = isRam ? ram[off] : rom[off];
      const lo = isRam ? ram[off + 1] : rom[off + 1];
      const word = (hi << 8) | lo;
      writeBus(out, 'D', 16, word);
      state._lastAddr = byteAddr;
      state._lastData = word;
      state._lastOp = 'READ';
    } else if (isRam && ctx.pass >= 4) {
      const word = readBus(inputs, 'D', 16);
      if (uds) ram[off] = (word >> 8) & 0xff;
      if (lds) ram[off + 1] = word & 0xff;
      state._lastAddr = byteAddr;
      state._lastData = word;
      state._lastOp = 'WRITE';
    }
  } else {
    state._lastOp = 'IDLE';
  }

  const dbg: MemoryDebugState = {
    chip: 'MEM16 (32K ROM + 32K RAM)',
    kind: 'mem16',
    lastAddr: `$${hex(Number(state._lastAddr ?? 0), 4)}`,
    lastData: `$${hex(Number(state._lastData ?? 0), 4)}`,
    lastOp: (state._lastOp as 'IDLE' | 'READ' | 'WRITE') ?? 'IDLE',
    previewLines: formatRamPreview(ram, 0x8000, 6),
  };
  state._memDebug = dbg;
  return out;
}

// ==================== 4. W65C22 VIA ====================
export function stepVia6522(
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
  _config: Record<string, unknown>,
  ctx: RetroStepContext,
): Record<string, LogicLevel> {
  if (state._init !== true || isActiveLow(inputs, '/RES')) {
    state._init = true;
    state.ora = 0;
    state.orb = 0;
    state.ddra = 0;
    state.ddrb = 0;
    state.t1c = 0xffff;
    state.t1l = 0xffff;
    state.t2c = 0xffff;
    state.t2ll = 0xff;
    state.acr = 0;
    state.pcr = 0;
    state.ifr = 0;
    state.ier = 0;
    state.prevPhi2 = false;
    state.lastWriteTick = -1;
    state.lastReadTick = -1;
  }

  const out: Record<string, LogicLevel> = {};
  const phi2 = isHigh(inputs, 'PHI2');
  const cs1 = inputs.CS1 === '1' || inputs.CS1 === 'Z' || inputs.CS1 === undefined;
  const cs2 = isActiveLow(inputs, '/CS2');
  const selected = cs1 && cs2 && phi2;
  const rwb = inputs.RWB !== '0';
  const rs = readBus(inputs, 'RS', 4);

  // Decrement T1/T2 on rising edge of PHI2
  if (ctx.pass === 0) {
    if (!state.prevPhi2 && phi2) {
      let t1c = (Number(state.t1c) - 1) & 0xffff;
      if (t1c === 0xffff) {
        state.ifr = Number(state.ifr) | 0x40;
        if (Number(state.acr) & 0x40) t1c = Number(state.t1l) & 0xffff;
      }
      state.t1c = t1c;

      let t2c = (Number(state.t2c) - 1) & 0xffff;
      if (t2c === 0xffff) {
        state.ifr = Number(state.ifr) | 0x20;
      }
      state.t2c = t2c;
    }
    state.prevPhi2 = phi2;
  }

  const ddra = Number(state.ddra) & 0xff;
  const ddrb = Number(state.ddrb) & 0xff;
  const ora = Number(state.ora) & 0xff;
  const orb = Number(state.orb) & 0xff;

  const wrActive = selected && !rwb;
  if (!wrActive) {
    state.wrLatched = false;
  }
  if (wrActive && ctx.pass >= 4 && !state.wrLatched) {
    state.wrLatched = true;
    const val = readBus(inputs, 'D', 8);
    switch (rs) {
      case 0x0: state.orb = val; break;
      case 0x1: state.ora = val; break;
      case 0x2: state.ddrb = val; break;
      case 0x3: state.ddra = val; break;
      case 0x4: state.t1l = (Number(state.t1l) & 0xff00) | val; break;
      case 0x5:
        state.t1l = (val << 8) | (Number(state.t1l) & 0xff);
        state.t1c = Number(state.t1l);
        state.ifr = Number(state.ifr) & ~0x40;
        break;
      case 0x6: state.t1l = (Number(state.t1l) & 0xff00) | val; break;
      case 0x7: state.t1l = (val << 8) | (Number(state.t1l) & 0xff); break;
      case 0x8: state.t2ll = val; break;
      case 0x9:
        state.t2c = (val << 8) | (Number(state.t2ll) & 0xff);
        state.ifr = Number(state.ifr) & ~0x20;
        break;
      case 0xb: state.acr = val; break;
      case 0xc: state.pcr = val; break;
      case 0xd: state.ifr = Number(state.ifr) & ~(val & 0x7f); break;
      case 0xe:
        if (val & 0x80) state.ier = (Number(state.ier) | (val & 0x7f)) & 0x7f;
        else state.ier = Number(state.ier) & ~(val & 0x7f);
        break;
      case 0xf: state.ora = val; break;
    }
  } else if (selected && rwb) {
    const extA = readBus(inputs, 'PA', 8);
    const extB = readBus(inputs, 'PB', 8);
    const pinA = (ora & ddra) | (extA & ~ddra);
    const pinB = (orb & ddrb) | (extB & ~ddrb);
    let rd = 0;
    const ifrMasked = Number(state.ifr) & Number(state.ier) & 0x7f;
    switch (rs) {
      case 0x0: rd = pinB; break;
      case 0x1: rd = pinA; break;
      case 0x2: rd = ddrb; break;
      case 0x3: rd = ddra; break;
      case 0x4:
        rd = Number(state.t1c) & 0xff;
        if (ctx.pass >= 4) state.ifr = Number(state.ifr) & ~0x40;
        break;
      case 0x5: rd = (Number(state.t1c) >> 8) & 0xff; break;
      case 0x6: rd = Number(state.t1l) & 0xff; break;
      case 0x7: rd = (Number(state.t1l) >> 8) & 0xff; break;
      case 0x8:
        rd = Number(state.t2c) & 0xff;
        if (ctx.pass >= 4) state.ifr = Number(state.ifr) & ~0x20;
        break;
      case 0x9: rd = (Number(state.t2c) >> 8) & 0xff; break;
      case 0xb: rd = Number(state.acr) & 0xff; break;
      case 0xc: rd = Number(state.pcr) & 0xff; break;
      case 0xd: rd = (Number(state.ifr) & 0x7f) | (ifrMasked ? 0x80 : 0); break;
      case 0xe: rd = (Number(state.ier) & 0x7f) | 0x80; break;
      case 0xf: rd = pinA; break;
    }
    writeBus(out, 'D', 8, rd);
  }

  // Drive output pins on PA and PB where DDR bit = 1
  const finalDdra = Number(state.ddra) & 0xff;
  const finalDdrb = Number(state.ddrb) & 0xff;
  const finalOra = Number(state.ora) & 0xff;
  const finalOrb = Number(state.orb) & 0xff;
  for (let i = 0; i < 8; i++) {
    if ((finalDdra >> i) & 1) out[`PA${i}`] = (finalOra >> i) & 1 ? '1' : '0';
    if ((finalDdrb >> i) & 1) out[`PB${i}`] = (finalOrb >> i) & 1 ? '1' : '0';
  }
  const irq = (Number(state.ifr) & Number(state.ier) & 0x7f) !== 0;
  out['/IRQ'] = irq ? '0' : '1';
  return out;
}

// ==================== 5. W65C51 ACIA UART ====================
export function stepAcia6551(
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
  config: Record<string, unknown>,
  ctx: RetroStepContext,
): Record<string, LogicLevel> {
  if (state._init !== true || isActiveLow(inputs, '/RES')) {
    state._init = true;
    state.txLog = '';
    state.rxQueue = [] as number[];
    state.cmd = 0x02;
    state.ctrl = 0x00;
    state.lastWriteTick = -1;
    state.lastReadTick = -1;
    state.lastRxByte = 0;
  }
  const rxQueue = state.rxQueue as number[];
  ingestRxConfig(state, config, rxQueue);

  const out: Record<string, LogicLevel> = {};
  const phi2 = isHigh(inputs, 'PHI2');
  const cs0 = inputs.CS0 === '1' || inputs.CS0 === 'Z' || inputs.CS0 === undefined;
  const cs1 = isActiveLow(inputs, '/CS1');
  const selected = cs0 && cs1 && phi2;
  const rwb = inputs.RWB !== '0';
  const rs = readBus(inputs, 'RS', 2);

  const hasRx = rxQueue.length > 0;
  const irqActive = hasRx && (Number(state.cmd) & 0x02) === 0;
  const status = 0x10 | (hasRx ? 0x08 : 0) | (irqActive ? 0x80 : 0);

  const wrActive = selected && !rwb;
  const rdDataActive = selected && rwb && rs === 0;
  if (!wrActive) state.wrLatched = false;
  if (!rdDataActive) state.rdPopped = false;

  if (wrActive && ctx.pass >= 4 && !state.wrLatched) {
    state.wrLatched = true;
    const val = readBus(inputs, 'D', 8);
    if (rs === 0) state.txLog = appendTxChar(String(state.txLog), val);
    else if (rs === 1) state.cmd = Number(state.cmd) & 0xe0; // soft reset
    else if (rs === 2) state.cmd = val;
    else if (rs === 3) state.ctrl = val;
  } else if (selected && rwb) {
    let rd = 0;
    if (rs === 0) {
      if (!state.rdPopped && ctx.pass >= 4) {
        state.rdPopped = true;
        state.lastRxByte = rxQueue.length > 0 ? rxQueue.shift()! : 0;
      }
      rd = Number(state.lastRxByte);
    } else if (rs === 1) rd = status;
    else if (rs === 2) rd = Number(state.cmd) & 0xff;
    else rd = Number(state.ctrl) & 0xff;
    writeBus(out, 'D', 8, rd);
  }

  out['/IRQ'] = irqActive ? '0' : '1';
  out.TXD = '1';

  const dbg: UartDebugState = {
    chip: 'W65C51 ACIA',
    txLog: String(state.txLog),
    rxQueueLen: rxQueue.length,
    statusHex: `$${hex(status, 2)}`,
    irqActive,
  };
  state._uartDebug = dbg;
  return out;
}

// ==================== 6. Z80 PIO (Z8420) ====================
export function stepZ80Pio(
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
  _config: Record<string, unknown>,
  ctx: RetroStepContext,
): Record<string, LogicLevel> {
  if (state._init !== true) {
    state._init = true;
    state.outA = 0;
    state.outB = 0;
    state.dirA = 0xff; // 1 = output, 0 = input
    state.dirB = 0xff;
    state.expectMaskA = false;
    state.expectMaskB = false;
    state.lastWriteTick = -1;
  }
  const out: Record<string, LogicLevel> = {};
  const ce = isActiveLow(inputs, '/CE');
  const iorq = isActiveLow(inputs, '/IORQ');
  const rd = isActiveLow(inputs, '/RD');
  const wr = isActiveLow(inputs, '/WR');
  const isPortB = isHigh(inputs, 'B_A');
  const isCtrl = isHigh(inputs, 'C_D');

  const wrActive = ce && iorq && wr;
  if (!wrActive) state.wrLatched = false;
  if (wrActive && ctx.pass >= 4 && !state.wrLatched) {
    state.wrLatched = true;
    const val = readBus(inputs, 'D', 8);
    if (!isCtrl) {
      if (isPortB) state.outB = val;
      else state.outA = val;
    } else {
      if (!isPortB && state.expectMaskA) {
        state.dirA = (~val) & 0xff; // in Z80 PIO mode 3, 1=input, 0=output
        state.expectMaskA = false;
      } else if (isPortB && state.expectMaskB) {
        state.dirB = (~val) & 0xff;
        state.expectMaskB = false;
      } else if ((val & 0x0f) === 0x0f) {
        const mode = (val >> 6) & 3;
        if (!isPortB) {
          if (mode === 0) state.dirA = 0xff;
          else if (mode === 1) state.dirA = 0x00;
          else if (mode === 3) state.expectMaskA = true;
        } else {
          if (mode === 0) state.dirB = 0xff;
          else if (mode === 1) state.dirB = 0x00;
          else if (mode === 3) state.expectMaskB = true;
        }
      }
    }
  } else if (ce && iorq && rd && !isCtrl) {
    const dir = isPortB ? Number(state.dirB) : Number(state.dirA);
    const latched = isPortB ? Number(state.outB) : Number(state.outA);
    const ext = readBus(inputs, isPortB ? 'PB' : 'PA', 8);
    writeBus(out, 'D', 8, (latched & dir) | (ext & ~dir));
  }

  const dA = Number(state.dirA) & 0xff;
  const dB = Number(state.dirB) & 0xff;
  const oA = Number(state.outA) & 0xff;
  const oB = Number(state.outB) & 0xff;
  for (let i = 0; i < 8; i++) {
    if ((dA >> i) & 1) out[`PA${i}`] = (oA >> i) & 1 ? '1' : '0';
    if ((dB >> i) & 1) out[`PB${i}`] = (oB >> i) & 1 ? '1' : '0';
  }
  out['/INT'] = '1';
  return out;
}

// ==================== 7. Z80 SIO (Z8440) ====================
export function stepZ80Sio(
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
  config: Record<string, unknown>,
  ctx: RetroStepContext,
): Record<string, LogicLevel> {
  if (state._init !== true) {
    state._init = true;
    state.txLog = '';
    state.rxQueue = [] as number[];
    state.lastWriteTick = -1;
    state.lastReadTick = -1;
    state.lastRxByte = 0;
  }
  const rxQueue = state.rxQueue as number[];
  ingestRxConfig(state, config, rxQueue);

  const out: Record<string, LogicLevel> = {};
  const ce = isActiveLow(inputs, '/CE');
  const iorq = isActiveLow(inputs, '/IORQ');
  const rd = isActiveLow(inputs, '/RD');
  const wr = isActiveLow(inputs, '/WR');
  const isCtrl = isHigh(inputs, 'C_D');

  const status = 0x04 | (rxQueue.length > 0 ? 0x01 : 0);

  const wrActive = ce && iorq && wr;
  const rdDataActive = ce && iorq && rd && !isCtrl;
  if (!wrActive) state.wrLatched = false;
  if (!rdDataActive) state.rdPopped = false;

  if (wrActive && ctx.pass >= 4 && !state.wrLatched) {
    state.wrLatched = true;
    const val = readBus(inputs, 'D', 8);
    if (!isCtrl) {
      state.txLog = appendTxChar(String(state.txLog), val);
    }
  } else if (ce && iorq && rd) {
    if (isCtrl) {
      writeBus(out, 'D', 8, status);
    } else {
      if (!state.rdPopped && ctx.pass >= 4) {
        state.rdPopped = true;
        state.lastRxByte = rxQueue.length > 0 ? rxQueue.shift()! : 0;
      }
      writeBus(out, 'D', 8, Number(state.lastRxByte));
    }
  }

  out['/INT'] = '1';
  out.TXDA = '1';
  const dbg: UartDebugState = {
    chip: 'Z80 SIO (Z8440)',
    txLog: String(state.txLog),
    rxQueueLen: rxQueue.length,
    statusHex: `$${hex(status, 2)}`,
    irqActive: false,
  };
  state._uartDebug = dbg;
  return out;
}

// ==================== 8. Z80 CTC (Z8430) ====================
export function stepZ80Ctc(
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
  _config: Record<string, unknown>,
  ctx: RetroStepContext,
): Record<string, LogicLevel> {
  if (state._init !== true) {
    state._init = true;
    state.counts = [0, 0, 0, 0];
    state.consts = [0, 0, 0, 0];
    state.running = [false, false, false, false];
    state.expectConst = [false, false, false, false];
    state.zc = [false, false, false, false];
    state.prevClk = false;
    state.lastWriteTick = -1;
  }
  const counts = state.counts as number[];
  const consts = state.consts as number[];
  const running = state.running as boolean[];
  const expectConst = state.expectConst as boolean[];
  const zc = state.zc as boolean[];

  const out: Record<string, LogicLevel> = {};
  const clk = isHigh(inputs, 'CLK');
  const ce = isActiveLow(inputs, '/CE');
  const iorq = isActiveLow(inputs, '/IORQ');
  const rd = isActiveLow(inputs, '/RD');
  const wr = isActiveLow(inputs, '/WR');
  const ch = readBus(inputs, 'CS', 2);

  if (ctx.pass === 0) {
    if (!state.prevClk && clk) {
      for (let i = 0; i < 4; i++) {
        zc[i] = false;
        if (running[i]) {
          counts[i] = (counts[i] - 1) & 0xff;
          if (counts[i] === 0) {
            counts[i] = consts[i];
            zc[i] = true;
          }
        }
      }
    }
    state.prevClk = clk;
  }

  const wrActive = ce && iorq && wr;
  if (!wrActive) state.wrLatched = false;
  if (wrActive && ctx.pass >= 4 && !state.wrLatched) {
    state.wrLatched = true;
    const val = readBus(inputs, 'D', 8);
    if (expectConst[ch]) {
      consts[ch] = val || 256;
      counts[ch] = consts[ch] & 0xff;
      running[ch] = true;
      expectConst[ch] = false;
    } else if (val & 0x01) {
      if (val & 0x02) running[ch] = false;
      if (val & 0x04) expectConst[ch] = true;
    }
  } else if (ce && iorq && rd) {
    writeBus(out, 'D', 8, counts[ch] & 0xff);
  }

  out.ZC0 = zc[0] ? '1' : '0';
  out.ZC1 = zc[1] ? '1' : '0';
  out.ZC2 = zc[2] ? '1' : '0';
  out['/INT'] = zc.some(Boolean) ? '0' : '1';
  return out;
}

// ==================== 9. MC6821 PIA ====================
export function stepPia6821(
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
  _config: Record<string, unknown>,
  ctx: RetroStepContext,
): Record<string, LogicLevel> {
  if (state._init !== true || isActiveLow(inputs, '/RES')) {
    state._init = true;
    state.ora = 0;
    state.orb = 0;
    state.ddra = 0;
    state.ddrb = 0;
    state.cra = 0;
    state.crb = 0;
    state.lastWriteTick = -1;
  }

  const out: Record<string, LogicLevel> = {};
  const cs = isActiveLow(inputs, '/CS');
  const eClk = isHigh(inputs, 'E');
  const rwb = inputs.RWB !== '0';
  const rs = readBus(inputs, 'RS', 2);
  const selected = cs && eClk;

  const wrActive = selected && !rwb;
  if (!wrActive) state.wrLatched = false;
  if (wrActive && ctx.pass >= 4 && !state.wrLatched) {
    state.wrLatched = true;
    const val = readBus(inputs, 'D', 8);
    if (rs === 0) {
      if (Number(state.cra) & 0x04) state.ora = val;
      else state.ddra = val;
    } else if (rs === 1) {
      state.cra = val & 0x3f;
    } else if (rs === 2) {
      if (Number(state.crb) & 0x04) state.orb = val;
      else state.ddrb = val;
    } else {
      state.crb = val & 0x3f;
    }
  } else if (selected && rwb) {
    let rd = 0;
    const ddra = Number(state.ddra) & 0xff;
    const ddrb = Number(state.ddrb) & 0xff;
    if (rs === 0) {
      if (Number(state.cra) & 0x04) rd = (Number(state.ora) & ddra) | (readBus(inputs, 'PA', 8) & ~ddra);
      else rd = ddra;
    } else if (rs === 1) rd = Number(state.cra) & 0xff;
    else if (rs === 2) {
      if (Number(state.crb) & 0x04) rd = (Number(state.orb) & ddrb) | (readBus(inputs, 'PB', 8) & ~ddrb);
      else rd = ddrb;
    } else rd = Number(state.crb) & 0xff;
    writeBus(out, 'D', 8, rd);
  }

  const ddra = Number(state.ddra) & 0xff;
  const ddrb = Number(state.ddrb) & 0xff;
  const ora = Number(state.ora) & 0xff;
  const orb = Number(state.orb) & 0xff;
  for (let i = 0; i < 8; i++) {
    if ((ddra >> i) & 1) out[`PA${i}`] = (ora >> i) & 1 ? '1' : '0';
    if ((ddrb >> i) & 1) out[`PB${i}`] = (orb >> i) & 1 ? '1' : '0';
  }
  out['/IRQ'] = '1';
  return out;
}

// ==================== 10. MC6850 ACIA UART ====================
export function stepAcia6850(
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
  config: Record<string, unknown>,
  ctx: RetroStepContext,
): Record<string, LogicLevel> {
  if (state._init !== true) {
    state._init = true;
    state.txLog = '';
    state.rxQueue = [] as number[];
    state.ctrl = 0;
    state.lastWriteTick = -1;
    state.lastReadTick = -1;
    state.lastRxByte = 0;
  }
  const rxQueue = state.rxQueue as number[];
  ingestRxConfig(state, config, rxQueue);

  const out: Record<string, LogicLevel> = {};
  const cs = isActiveLow(inputs, '/CS');
  const eClk = isHigh(inputs, 'E');
  const rwb = inputs.RWB !== '0';
  const rs = isHigh(inputs, 'RS');
  const selected = cs && eClk;

  const status = 0x02 | (rxQueue.length > 0 ? 0x01 : 0);

  const wrActive = selected && !rwb;
  const rdDataActive = selected && rwb && rs;
  if (!wrActive) state.wrLatched = false;
  if (!rdDataActive) state.rdPopped = false;

  if (wrActive && ctx.pass >= 4 && !state.wrLatched) {
    state.wrLatched = true;
    const val = readBus(inputs, 'D', 8);
    if (!rs) {
      state.ctrl = val;
      if ((val & 0x03) === 0x03) rxQueue.length = 0; // Master Reset
    } else {
      state.txLog = appendTxChar(String(state.txLog), val);
    }
  } else if (selected && rwb) {
    if (!rs) {
      writeBus(out, 'D', 8, status);
    } else {
      if (!state.rdPopped && ctx.pass >= 4) {
        state.rdPopped = true;
        state.lastRxByte = rxQueue.length > 0 ? rxQueue.shift()! : 0;
      }
      writeBus(out, 'D', 8, Number(state.lastRxByte));
    }
  }

  out['/IRQ'] = '1';
  out.TXD = '1';
  const dbg: UartDebugState = {
    chip: 'MC6850 ACIA',
    txLog: String(state.txLog),
    rxQueueLen: rxQueue.length,
    statusHex: `$${hex(status, 2)}`,
    irqActive: false,
  };
  state._uartDebug = dbg;
  return out;
}

// ==================== 11. i8255A PPI ====================
export function stepPpi8255(
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
  _config: Record<string, unknown>,
  ctx: RetroStepContext,
): Record<string, LogicLevel> {
  if (state._init !== true || isHigh(inputs, 'RES')) {
    state._init = true;
    state.pa = 0;
    state.pb = 0;
    state.pc = 0;
    state.ctrl = 0x9b; // all inputs by default on reset
    state.lastWriteTick = -1;
  }

  const out: Record<string, LogicLevel> = {};
  const cs = isActiveLow(inputs, '/CS');
  const rd = isActiveLow(inputs, '/RD');
  const wr = isActiveLow(inputs, '/WR');
  const reg = readBus(inputs, 'A', 2);

  const wrActive = cs && wr;
  if (!wrActive) state.wrLatched = false;
  if (wrActive && ctx.pass >= 4 && !state.wrLatched) {
    state.wrLatched = true;
    const val = readBus(inputs, 'D', 8);
    if (reg === 0) state.pa = val;
    else if (reg === 1) state.pb = val;
    else if (reg === 2) state.pc = val;
    else {
      if (val & 0x80) {
        state.ctrl = val;
      } else {
        // BSR mode: bit set/reset on Port C
        const bit = (val >> 1) & 7;
        if (val & 1) state.pc = Number(state.pc) | (1 << bit);
        else state.pc = Number(state.pc) & ~(1 << bit);
      }
    }
  } else if (cs && rd) {
    const ctrl = Number(state.ctrl);
    if (reg === 0) writeBus(out, 'D', 8, ctrl & 0x10 ? readBus(inputs, 'PA', 8) : Number(state.pa));
    else if (reg === 1) writeBus(out, 'D', 8, ctrl & 0x02 ? readBus(inputs, 'PB', 8) : Number(state.pb));
    else if (reg === 2) {
      const extC = readBus(inputs, 'PC', 8);
      const hi = ctrl & 0x08 ? extC & 0xf0 : Number(state.pc) & 0xf0;
      const lo = ctrl & 0x01 ? extC & 0x0f : Number(state.pc) & 0x0f;
      writeBus(out, 'D', 8, hi | lo);
    } else {
      writeBus(out, 'D', 8, ctrl);
    }
  }

  const ctrl = Number(state.ctrl);
  if (!(ctrl & 0x10)) writeBus(out, 'PA', 8, Number(state.pa));
  if (!(ctrl & 0x02)) writeBus(out, 'PB', 8, Number(state.pb));
  for (let i = 0; i < 4; i++) {
    if (!(ctrl & 0x01)) out[`PC${i}`] = (Number(state.pc) >> i) & 1 ? '1' : '0';
  }
  for (let i = 4; i < 8; i++) {
    if (!(ctrl & 0x08)) out[`PC${i}`] = (Number(state.pc) >> i) & 1 ? '1' : '0';
  }
  return out;
}

// ==================== 12. i8251A USART ====================
export function stepUsart8251(
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
  config: Record<string, unknown>,
  ctx: RetroStepContext,
): Record<string, LogicLevel> {
  if (state._init !== true || isHigh(inputs, 'RES')) {
    state._init = true;
    state.txLog = '';
    state.rxQueue = [] as number[];
    state.lastWriteTick = -1;
    state.lastReadTick = -1;
    state.lastRxByte = 0;
  }
  const rxQueue = state.rxQueue as number[];
  ingestRxConfig(state, config, rxQueue);

  const out: Record<string, LogicLevel> = {};
  const cs = isActiveLow(inputs, '/CS');
  const rd = isActiveLow(inputs, '/RD');
  const wr = isActiveLow(inputs, '/WR');
  const isCtrl = isHigh(inputs, 'C_D');

  const status = 0x05 | (rxQueue.length > 0 ? 0x02 : 0); // TxRDY | TxE | RxRDY

  const wrActive = cs && wr;
  const rdDataActive = cs && rd && !isCtrl;
  if (!wrActive) state.wrLatched = false;
  if (!rdDataActive) state.rdPopped = false;

  if (wrActive && ctx.pass >= 4 && !state.wrLatched) {
    state.wrLatched = true;
    const val = readBus(inputs, 'D', 8);
    if (!isCtrl) {
      state.txLog = appendTxChar(String(state.txLog), val);
    }
  } else if (cs && rd) {
    if (isCtrl) {
      writeBus(out, 'D', 8, status);
    } else {
      if (!state.rdPopped && ctx.pass >= 4) {
        state.rdPopped = true;
        state.lastRxByte = rxQueue.length > 0 ? rxQueue.shift()! : 0;
      }
      writeBus(out, 'D', 8, Number(state.lastRxByte));
    }
  }

  out.TXD = '1';
  const dbg: UartDebugState = {
    chip: 'i8251A USART',
    txLog: String(state.txLog),
    rxQueueLen: rxQueue.length,
    statusHex: `$${hex(status, 2)}`,
    irqActive: false,
  };
  state._uartDebug = dbg;
  return out;
}
