import { LogicLevel } from '../../types/circuit';
import {
  CpuDebugState,
  RetroStepContext,
  UartDebugState,
  hex,
  isActiveLow,
  isHigh,
  readBus,
  writeBus,
} from './busHelpers';

interface Z80BusStep {
  kind: 'read' | 'write' | 'ioread' | 'iowrite';
  addr: number; // 16-bit logical (translated to 20-bit physical on Z180)
  data: number;
  m1: boolean;
  onDone: (cpu: CpuZ80, val: number) => void;
}

interface CpuZ80 {
  isZ180: boolean;
  a: number;
  f: number;
  b: number;
  c: number;
  d: number;
  e: number;
  h: number;
  l: number;
  a2: number;
  f2: number;
  b2: number;
  c2: number;
  d2: number;
  e2: number;
  h2: number;
  l2: number;
  ix: number;
  iy: number;
  sp: number;
  pc: number;
  i: number;
  r: number;
  iff1: boolean;
  iff2: boolean;
  im: number;
  halted: boolean;
  cycles: number;
  lastInstr: string;
  prevClk: boolean;
  prevNmi: boolean;
  nmiPending: boolean;
  queue: Z80BusStep[];
  activeBus: Z80BusStep | null;
  lastPhysAddr: number;
  lastData: number;
  // Z180 internal MMU & ASCI0 registers
  cbar: number;
  cbr: number;
  bbr: number;
  icr: number;
  asciTxLog: string;
  asciRxQueue: number[];
  asciStat0: number;
  lastRxSeq: number;
}

const F_C = 0x01;
const F_N = 0x02;
const F_PV = 0x04;
const F_H = 0x10;
const F_Z = 0x40;
const F_S = 0x80;

function parity(v: number): number {
  let x = v & 0xff;
  x ^= x >> 4;
  x ^= x >> 2;
  x ^= x >> 1;
  return (x & 1) === 0 ? F_PV : 0;
}

function getReg8(cpu: CpuZ80, idx: number): number {
  switch (idx & 7) {
    case 0:
      return cpu.b;
    case 1:
      return cpu.c;
    case 2:
      return cpu.d;
    case 3:
      return cpu.e;
    case 4:
      return cpu.h;
    case 5:
      return cpu.l;
    case 7:
      return cpu.a;
    default:
      return 0;
  }
}

function setReg8(cpu: CpuZ80, idx: number, v: number): void {
  const b = v & 0xff;
  switch (idx & 7) {
    case 0:
      cpu.b = b;
      break;
    case 1:
      cpu.c = b;
      break;
    case 2:
      cpu.d = b;
      break;
    case 3:
      cpu.e = b;
      break;
    case 4:
      cpu.h = b;
      break;
    case 5:
      cpu.l = b;
      break;
    case 7:
      cpu.a = b;
      break;
  }
}

function getRP(cpu: CpuZ80, rp: number, useAf = false): number {
  switch (rp & 3) {
    case 0:
      return (cpu.b << 8) | cpu.c;
    case 1:
      return (cpu.d << 8) | cpu.e;
    case 2:
      return (cpu.h << 8) | cpu.l;
    default:
      return useAf ? (cpu.a << 8) | cpu.f : cpu.sp;
  }
}

function setRP(cpu: CpuZ80, rp: number, val: number, useAf = false): void {
  const w = val & 0xffff;
  switch (rp & 3) {
    case 0:
      cpu.b = (w >> 8) & 0xff;
      cpu.c = w & 0xff;
      break;
    case 1:
      cpu.d = (w >> 8) & 0xff;
      cpu.e = w & 0xff;
      break;
    case 2:
      cpu.h = (w >> 8) & 0xff;
      cpu.l = w & 0xff;
      break;
    default:
      if (useAf) {
        cpu.a = (w >> 8) & 0xff;
        cpu.f = w & 0xff;
      } else {
        cpu.sp = w;
      }
      break;
  }
}

function translateZ180Addr(cpu: CpuZ80, addr16: number): number {
  if (!cpu.isZ180) return addr16 & 0xffff;
  const page = (addr16 >> 12) & 0x0f;
  const ba = cpu.cbar & 0x0f;
  const ca = (cpu.cbar >> 4) & 0x0f;
  if (page >= ca) {
    return ((addr16 + (cpu.cbr << 12)) & 0xfffff) >>> 0;
  }
  if (page >= ba) {
    return ((addr16 + (cpu.bbr << 12)) & 0xfffff) >>> 0;
  }
  return addr16 & 0xffff;
}

function condTrue(cpu: CpuZ80, cc: number): boolean {
  switch (cc & 7) {
    case 0:
      return !(cpu.f & F_Z); // NZ
    case 1:
      return Boolean(cpu.f & F_Z); // Z
    case 2:
      return !(cpu.f & F_C); // NC
    case 3:
      return Boolean(cpu.f & F_C); // C
    case 4:
      return !(cpu.f & F_PV); // PO
    case 5:
      return Boolean(cpu.f & F_PV); // PE
    case 6:
      return !(cpu.f & F_S); // P
    default:
      return Boolean(cpu.f & F_S); // M
  }
}

function aluOp(cpu: CpuZ80, op: number, val: number): void {
  const a = cpu.a;
  const v = val & 0xff;
  switch (op & 7) {
    case 0: // ADD
    case 1: {
      // ADC
      const c = op === 1 && cpu.f & F_C ? 1 : 0;
      const res = a + v + c;
      const b = res & 0xff;
      cpu.f =
        (b & 0x80 ? F_S : 0) |
        (b === 0 ? F_Z : 0) |
        (((a & 0xf) + (v & 0xf) + c > 0xf) ? F_H : 0) |
        ((~(a ^ v) & (a ^ b) & 0x80) ? F_PV : 0) |
        (res > 0xff ? F_C : 0);
      cpu.a = b;
      break;
    }
    case 2: // SUB
    case 3: // SBC
    case 7: {
      // CP
      const c = op === 3 && cpu.f & F_C ? 1 : 0;
      const res = a - v - c;
      const b = res & 0xff;
      cpu.f =
        F_N |
        (b & 0x80 ? F_S : 0) |
        (b === 0 ? F_Z : 0) |
        (((a & 0xf) - (v & 0xf) - c < 0) ? F_H : 0) |
        (((a ^ v) & (a ^ b) & 0x80) ? F_PV : 0) |
        (res < 0 ? F_C : 0);
      if (op !== 7) cpu.a = b;
      break;
    }
    case 4: {
      // AND
      const b = a & v;
      cpu.a = b;
      cpu.f = F_H | (b & 0x80 ? F_S : 0) | (b === 0 ? F_Z : 0) | parity(b);
      break;
    }
    case 5: {
      // XOR
      const b = a ^ v;
      cpu.a = b;
      cpu.f = (b & 0x80 ? F_S : 0) | (b === 0 ? F_Z : 0) | parity(b);
      break;
    }
    case 6: {
      // OR
      const b = a | v;
      cpu.a = b;
      cpu.f = (b & 0x80 ? F_S : 0) | (b === 0 ? F_Z : 0) | parity(b);
      break;
    }
  }
}

function inc8(cpu: CpuZ80, v: number): number {
  const b = (v + 1) & 0xff;
  cpu.f =
    (cpu.f & F_C) |
    (b & 0x80 ? F_S : 0) |
    (b === 0 ? F_Z : 0) |
    ((v & 0x0f) === 0x0f ? F_H : 0) |
    (v === 0x7f ? F_PV : 0);
  return b;
}

function dec8(cpu: CpuZ80, v: number): number {
  const b = (v - 1) & 0xff;
  cpu.f =
    (cpu.f & F_C) |
    F_N |
    (b & 0x80 ? F_S : 0) |
    (b === 0 ? F_Z : 0) |
    ((v & 0x0f) === 0 ? F_H : 0) |
    (v === 0x80 ? F_PV : 0);
  return b;
}

function pushRead(cpu: CpuZ80, addr: number, m1: boolean, onDone: (c: CpuZ80, v: number) => void): void {
  cpu.queue.push({ kind: 'read', addr: addr & 0xffff, data: 0, m1, onDone });
}

function pushWrite(cpu: CpuZ80, addr: number, data: number, onDone?: (c: CpuZ80) => void): void {
  cpu.queue.push({
    kind: 'write',
    addr: addr & 0xffff,
    data: data & 0xff,
    m1: false,
    onDone: (c) => {
      if (onDone) onDone(c);
    },
  });
}

function pushIoRead(cpu: CpuZ80, port: number, onDone: (c: CpuZ80, v: number) => void): void {
  // Handle Z180 internal I/O ports (0x00..0x3F when ICR=0) directly while still emitting bus cycle
  cpu.queue.push({
    kind: 'ioread',
    addr: port & 0xffff,
    data: 0,
    m1: false,
    onDone: (c, busVal) => {
      if (c.isZ180) {
        const ioBase = c.icr & 0xc0;
        const p8 = port & 0xff;
        if (p8 >= ioBase && p8 < ioBase + 0x40) {
          const reg = p8 - ioBase;
          if (reg === 0x04) {
            // STAT0: bit 7=RDRF, bit 1=TDRE
            const stat = (c.asciRxQueue.length > 0 ? 0x80 : 0) | 0x02;
            onDone(c, stat);
            return;
          }
          if (reg === 0x08) {
            // RDR0
            const rx = c.asciRxQueue.shift() ?? 0;
            onDone(c, rx);
            return;
          }
          if (reg === 0x38) {
            onDone(c, c.cbr);
            return;
          }
          if (reg === 0x39) {
            onDone(c, c.bbr);
            return;
          }
          if (reg === 0x3a) {
            onDone(c, c.cbar);
            return;
          }
        }
      }
      onDone(c, busVal);
    },
  });
}

function pushIoWrite(cpu: CpuZ80, port: number, data: number, onDone?: (c: CpuZ80) => void): void {
  const b = data & 0xff;
  if (cpu.isZ180) {
    const ioBase = cpu.icr & 0xc0;
    const p8 = port & 0xff;
    if (p8 >= ioBase && p8 < ioBase + 0x40) {
      const reg = p8 - ioBase;
      if (reg === 0x06) {
        // TDR0 (ASCI0 TX)
        const ch = b === 13 ? '' : b === 10 ? '\n' : b >= 32 && b < 127 ? String.fromCharCode(b) : '.';
        cpu.asciTxLog = (cpu.asciTxLog + ch).slice(-1200);
      } else if (reg === 0x38) cpu.cbr = b;
      else if (reg === 0x39) cpu.bbr = b;
      else if (reg === 0x3a) cpu.cbar = b;
      else if (reg === 0x3f) cpu.icr = b;
    }
  }
  cpu.queue.push({
    kind: 'iowrite',
    addr: port & 0xffff,
    data: b,
    m1: false,
    onDone: (c) => {
      if (onDone) onDone(c);
    },
  });
}

function fetchByte(cpu: CpuZ80, onDone: (c: CpuZ80, v: number) => void): void {
  const addr = cpu.pc & 0xffff;
  cpu.pc = (cpu.pc + 1) & 0xffff;
  pushRead(cpu, addr, false, onDone);
}

function fetchWord(cpu: CpuZ80, onDone: (c: CpuZ80, w: number) => void): void {
  let lo = 0;
  fetchByte(cpu, (_c, v) => {
    lo = v;
  });
  fetchByte(cpu, (c, hi) => {
    onDone(c, ((hi << 8) | lo) & 0xffff);
  });
}

function pushStack16(cpu: CpuZ80, val: number, onDone?: (c: CpuZ80) => void): void {
  cpu.sp = (cpu.sp - 1) & 0xffff;
  pushWrite(cpu, cpu.sp, (val >> 8) & 0xff);
  cpu.sp = (cpu.sp - 1) & 0xffff;
  pushWrite(cpu, cpu.sp, val & 0xff, onDone);
}

function popStack16(cpu: CpuZ80, onDone: (c: CpuZ80, w: number) => void): void {
  let lo = 0;
  pushRead(cpu, cpu.sp, false, (_c, v) => {
    lo = v;
  });
  cpu.sp = (cpu.sp + 1) & 0xffff;
  pushRead(cpu, cpu.sp, false, (c, hi) => {
    onDone(c, ((hi << 8) | lo) & 0xffff);
  });
  cpu.sp = (cpu.sp + 1) & 0xffff;
}

function scheduleFetch(cpu: CpuZ80): void {
  if (cpu.halted) return;
  const opPc = cpu.pc & 0xffff;
  cpu.pc = (opPc + 1) & 0xffff;
  cpu.r = (cpu.r & 0x80) | ((cpu.r + 1) & 0x7f);
  pushRead(cpu, opPc, true, (c, op) => decodeMain(c, op, null));
}

function applyCbOp(cpu: CpuZ80, op: number, val: number): { writeBack: boolean; res: number } {
  const grp = (op >> 6) & 3;
  const y = (op >> 3) & 7;
  let r = val & 0xff;
  if (grp === 0) {
    let carry = 0;
    switch (y) {
      case 0: // RLC
        carry = (r >> 7) & 1;
        r = ((r << 1) | carry) & 0xff;
        break;
      case 1: // RRC
        carry = r & 1;
        r = ((r >> 1) | (carry << 7)) & 0xff;
        break;
      case 2: // RL
        carry = (r >> 7) & 1;
        r = ((r << 1) | (cpu.f & F_C ? 1 : 0)) & 0xff;
        break;
      case 3: // RR
        carry = r & 1;
        r = ((r >> 1) | (cpu.f & F_C ? 0x80 : 0)) & 0xff;
        break;
      case 4: // SLA
        carry = (r >> 7) & 1;
        r = (r << 1) & 0xff;
        break;
      case 5: // SRA
        carry = r & 1;
        r = ((r >> 1) | (r & 0x80)) & 0xff;
        break;
      case 6: // SLL
        carry = (r >> 7) & 1;
        r = ((r << 1) | 1) & 0xff;
        break;
      default: // SRL
        carry = r & 1;
        r = (r >> 1) & 0xff;
        break;
    }
    cpu.f = (r & 0x80 ? F_S : 0) | (r === 0 ? F_Z : 0) | parity(r) | (carry ? F_C : 0);
    return { writeBack: true, res: r };
  }
  if (grp === 1) {
    // BIT y, r
    const bitSet = (r & (1 << y)) !== 0;
    cpu.f = (cpu.f & F_C) | F_H | (bitSet ? 0 : F_Z | F_PV);
    return { writeBack: false, res: r };
  }
  if (grp === 2) {
    // RES y, r
    return { writeBack: true, res: r & ~(1 << y) & 0xff };
  }
  // SET y, r
  return { writeBack: true, res: (r | (1 << y)) & 0xff };
}

function decodeEd(cpu: CpuZ80, op: number): void {
  cpu.lastInstr = `ED $${hex(op, 2)}`;
  // Z180 instructions
  if (cpu.isZ180) {
    if (op === 0x4c || op === 0x5c || op === 0x6c || op === 0x7c) {
      // MLT BC/DE/HL/SP
      const rp = (op >> 4) & 3;
      const w = getRP(cpu, rp);
      const prod = (((w >> 8) & 0xff) * (w & 0xff)) & 0xffff;
      setRP(cpu, rp, prod);
      cpu.lastInstr = `MLT RP${rp}`;
      scheduleFetch(cpu);
      return;
    }
    if ((op & 0xc7) === 0x00 && op !== 0x30) {
      // IN0 r,(n)
      const rIdx = (op >> 3) & 7;
      fetchByte(cpu, (c, port) => {
        c.lastInstr = `IN0 ($${hex(port, 2)})`;
        pushIoRead(c, port, (cc, v) => {
          setReg8(cc, rIdx, v);
          cc.f = (cc.f & F_C) | (v & 0x80 ? F_S : 0) | (v === 0 ? F_Z : 0) | parity(v);
          scheduleFetch(cc);
        });
      });
      return;
    }
    if ((op & 0xc7) === 0x01 && op !== 0x31) {
      // OUT0 (n),r
      const rIdx = (op >> 3) & 7;
      fetchByte(cpu, (c, port) => {
        c.lastInstr = `OUT0 ($${hex(port, 2)})`;
        pushIoWrite(c, port, getReg8(c, rIdx), (cc) => scheduleFetch(cc));
      });
      return;
    }
    if (op === 0x64) {
      // TST n
      fetchByte(cpu, (c, n) => {
        const res = c.a & n;
        c.f = F_H | (res & 0x80 ? F_S : 0) | (res === 0 ? F_Z : 0) | parity(res);
        scheduleFetch(c);
      });
      return;
    }
    if (op === 0x76) {
      cpu.halted = true;
      cpu.lastInstr = 'SLP';
      return;
    }
  }

  // Standard Z80 ED instructions
  if (op === 0x44) {
    // NEG
    const old = cpu.a;
    cpu.a = 0;
    aluOp(cpu, 2, old);
    cpu.lastInstr = 'NEG';
    scheduleFetch(cpu);
    return;
  }
  if (op === 0x45 || op === 0x4d) {
    // RETN / RETI
    cpu.iff1 = cpu.iff2;
    cpu.lastInstr = op === 0x4d ? 'RETI' : 'RETN';
    popStack16(cpu, (c, w) => {
      c.pc = w;
      scheduleFetch(c);
    });
    return;
  }
  if (op === 0x46 || op === 0x56 || op === 0x5e) {
    cpu.im = op === 0x46 ? 0 : op === 0x56 ? 1 : 2;
    cpu.lastInstr = `IM ${cpu.im}`;
    scheduleFetch(cpu);
    return;
  }
  if (op === 0x47) {
    cpu.i = cpu.a;
    scheduleFetch(cpu);
    return;
  }
  if (op === 0x4f) {
    cpu.r = cpu.a;
    scheduleFetch(cpu);
    return;
  }
  if (op === 0x57 || op === 0x5f) {
    cpu.a = op === 0x57 ? cpu.i : cpu.r;
    scheduleFetch(cpu);
    return;
  }
  if ((op & 0xc7) === 0x40) {
    // IN r,(C)
    const rIdx = (op >> 3) & 7;
    const port = (cpu.b << 8) | cpu.c;
    cpu.lastInstr = `IN r,(C)`;
    pushIoRead(cpu, port, (c, v) => {
      if (rIdx !== 6) setReg8(c, rIdx, v);
      c.f = (c.f & F_C) | (v & 0x80 ? F_S : 0) | (v === 0 ? F_Z : 0) | parity(v);
      scheduleFetch(c);
    });
    return;
  }
  if ((op & 0xc7) === 0x41) {
    // OUT (C),r
    const rIdx = (op >> 3) & 7;
    const port = (cpu.b << 8) | cpu.c;
    cpu.lastInstr = `OUT (C),r`;
    pushIoWrite(cpu, port, rIdx === 6 ? 0 : getReg8(cpu, rIdx), (c) => scheduleFetch(c));
    return;
  }
  if (op === 0xb0 || op === 0xa0) {
    // LDIR / LDI
    const hl = (cpu.h << 8) | cpu.l;
    const de = (cpu.d << 8) | cpu.e;
    cpu.lastInstr = op === 0xb0 ? 'LDIR' : 'LDI';
    pushRead(cpu, hl, false, (c, v) => {
      pushWrite(c, de, v, (cc) => {
        setRP(cc, 2, (hl + 1) & 0xffff);
        setRP(cc, 1, (de + 1) & 0xffff);
        const bc = (getRP(cc, 0) - 1) & 0xffff;
        setRP(cc, 0, bc);
        if (op === 0xb0 && bc !== 0) {
          cc.pc = (cc.pc - 2) & 0xffff;
        }
        scheduleFetch(cc);
      });
    });
    return;
  }
  if ((op & 0xcf) === 0x43) {
    // LD (nn),rp
    const rp = (op >> 4) & 3;
    const val = getRP(cpu, rp);
    fetchWord(cpu, (c, nn) => {
      pushWrite(c, nn, val & 0xff);
      pushWrite(c, (nn + 1) & 0xffff, (val >> 8) & 0xff, (cc) => scheduleFetch(cc));
    });
    return;
  }
  if ((op & 0xcf) === 0x4b) {
    // LD rp,(nn)
    const rp = (op >> 4) & 3;
    fetchWord(cpu, (c, nn) => {
      let lo = 0;
      pushRead(c, nn, false, (_cc, v) => {
        lo = v;
      });
      pushRead(c, (nn + 1) & 0xffff, false, (cc, hi) => {
        setRP(cc, rp, (hi << 8) | lo);
        scheduleFetch(cc);
      });
    });
    return;
  }
  scheduleFetch(cpu);
}

function decodeMain(cpu: CpuZ80, op: number, idxMode: 'IX' | 'IY' | null): void {
  const getHL = () => (idxMode === 'IX' ? cpu.ix : idxMode === 'IY' ? cpu.iy : (cpu.h << 8) | cpu.l);
  const setHL = (w: number) => {
    const v = w & 0xffff;
    if (idxMode === 'IX') cpu.ix = v;
    else if (idxMode === 'IY') cpu.iy = v;
    else {
      cpu.h = (v >> 8) & 0xff;
      cpu.l = v & 0xff;
    }
  };

  if (op === 0xdd) {
    fetchByte(cpu, (c, nextOp) => decodeMain(c, nextOp, 'IX'));
    return;
  }
  if (op === 0xfd) {
    fetchByte(cpu, (c, nextOp) => decodeMain(c, nextOp, 'IY'));
    return;
  }
  if (op === 0xed) {
    fetchByte(cpu, (c, nextOp) => decodeEd(c, nextOp));
    return;
  }
  if (op === 0xcb) {
    fetchByte(cpu, (c, cbOp) => {
      const r = cbOp & 7;
      c.lastInstr = `CB $${hex(cbOp, 2)}`;
      if (r === 6) {
        const addr = getHL();
        pushRead(c, addr, false, (cc, v) => {
          const out = applyCbOp(cc, cbOp, v);
          if (out.writeBack) {
            pushWrite(cc, addr, out.res, (ccc) => scheduleFetch(ccc));
          } else {
            scheduleFetch(cc);
          }
        });
      } else {
        const out = applyCbOp(c, cbOp, getReg8(c, r));
        if (out.writeBack) setReg8(c, r, out.res);
        scheduleFetch(c);
      }
    });
    return;
  }

  // HALT
  if (op === 0x76) {
    cpu.halted = true;
    cpu.lastInstr = 'HALT';
    return;
  }

  // LD r, r' (0x40..0x7F excluding 0x76)
  if (op >= 0x40 && op <= 0x7f) {
    const dst = (op >> 3) & 7;
    const src = op & 7;
    cpu.lastInstr = `LD r${dst},r${src}`;
    const finish = (c: CpuZ80, ea: number) => {
      if (src === 6) {
        pushRead(c, ea, false, (cc, v) => {
          setReg8(cc, dst, v);
          scheduleFetch(cc);
        });
      } else if (dst === 6) {
        pushWrite(c, ea, getReg8(c, src), (cc) => scheduleFetch(cc));
      } else {
        setReg8(c, dst, getReg8(c, src));
        scheduleFetch(c);
      }
    };
    if ((src === 6 || dst === 6) && idxMode) {
      fetchByte(cpu, (c, d) => finish(c, (getHL() + (d < 128 ? d : d - 256)) & 0xffff));
    } else {
      finish(cpu, getHL());
    }
    return;
  }

  // ALU A, r (0x80..0xBF)
  if (op >= 0x80 && op <= 0xbf) {
    const alu = (op >> 3) & 7;
    const src = op & 7;
    cpu.lastInstr = ['ADD', 'ADC', 'SUB', 'SBC', 'AND', 'XOR', 'OR', 'CP'][alu];
    if (src === 6) {
      if (idxMode) {
        fetchByte(cpu, (c, d) => {
          const ea = (getHL() + (d < 128 ? d : d - 256)) & 0xffff;
          pushRead(c, ea, false, (cc, v) => {
            aluOp(cc, alu, v);
            scheduleFetch(cc);
          });
        });
      } else {
        pushRead(cpu, getHL(), false, (c, v) => {
          aluOp(c, alu, v);
          scheduleFetch(c);
        });
      }
    } else {
      aluOp(cpu, alu, getReg8(cpu, src));
      scheduleFetch(cpu);
    }
    return;
  }

  // ALU A, n (0xC6, CE, D6, DE, E6, EE, F6, FE)
  if ((op & 0xc7) === 0xc6) {
    const alu = (op >> 3) & 7;
    fetchByte(cpu, (c, n) => {
      c.lastInstr = `${['ADD', 'ADC', 'SUB', 'SBC', 'AND', 'XOR', 'OR', 'CP'][alu]} $${hex(n, 2)}`;
      aluOp(c, alu, n);
      scheduleFetch(c);
    });
    return;
  }

  // LD r, n (0x06, 0E, 16, 1E, 26, 2E, 36, 3E)
  if ((op & 0xc7) === 0x06) {
    const dst = (op >> 3) & 7;
    if (dst === 6) {
      if (idxMode) {
        fetchByte(cpu, (c, d) => {
          const ea = (getHL() + (d < 128 ? d : d - 256)) & 0xffff;
          fetchByte(c, (cc, n) => {
            cc.lastInstr = `LD (${idxMode}+d),$${hex(n, 2)}`;
            pushWrite(cc, ea, n, (ccc) => scheduleFetch(ccc));
          });
        });
      } else {
        fetchByte(cpu, (c, n) => {
          c.lastInstr = `LD (HL),$${hex(n, 2)}`;
          pushWrite(c, getHL(), n, (cc) => scheduleFetch(cc));
        });
      }
    } else {
      fetchByte(cpu, (c, n) => {
        c.lastInstr = `LD ${['B', 'C', 'D', 'E', 'H', 'L', 'M', 'A'][dst]},$${hex(n, 2)}`;
        setReg8(c, dst, n);
        scheduleFetch(c);
      });
    }
    return;
  }

  // INC r / DEC r
  if ((op & 0xc7) === 0x04 || (op & 0xc7) === 0x05) {
    const r = (op >> 3) & 7;
    const isInc = (op & 1) === 0;
    cpu.lastInstr = `${isInc ? 'INC' : 'DEC'} ${['B', 'C', 'D', 'E', 'H', 'L', '(HL)', 'A'][r]}`;
    if (r === 6) {
      const addr = getHL();
      pushRead(cpu, addr, false, (c, v) => {
        const res = isInc ? inc8(c, v) : dec8(c, v);
        pushWrite(c, addr, res, (cc) => scheduleFetch(cc));
      });
    } else {
      setReg8(cpu, r, isInc ? inc8(cpu, getReg8(cpu, r)) : dec8(cpu, getReg8(cpu, r)));
      scheduleFetch(cpu);
    }
    return;
  }

  // LD rp, nn (0x01, 11, 21, 31)
  if ((op & 0xcf) === 0x01) {
    const rp = (op >> 4) & 3;
    fetchWord(cpu, (c, nn) => {
      c.lastInstr = `LD ${['BC', 'DE', idxMode ?? 'HL', 'SP'][rp]},$${hex(nn, 4)}`;
      if (rp === 2 && idxMode) setHL(nn);
      else setRP(c, rp, nn);
      scheduleFetch(c);
    });
    return;
  }

  // INC rp / DEC rp
  if ((op & 0xcf) === 0x03 || (op & 0xcf) === 0x0b) {
    const rp = (op >> 4) & 3;
    const delta = (op & 8) === 0 ? 1 : -1;
    cpu.lastInstr = `${delta > 0 ? 'INC' : 'DEC'} ${['BC', 'DE', idxMode ?? 'HL', 'SP'][rp]}`;
    if (rp === 2 && idxMode) setHL((getHL() + delta) & 0xffff);
    else setRP(cpu, rp, (getRP(cpu, rp) + delta) & 0xffff);
    scheduleFetch(cpu);
    return;
  }

  // ADD HL, rp
  if ((op & 0xcf) === 0x09) {
    const rp = (op >> 4) & 3;
    const hl = getHL();
    const rhs = rp === 2 && idxMode ? hl : getRP(cpu, rp);
    const sum = hl + rhs;
    cpu.f = (cpu.f & (F_S | F_Z | F_PV)) | (sum > 0xffff ? F_C : 0);
    setHL(sum & 0xffff);
    cpu.lastInstr = `ADD HL,RP${rp}`;
    scheduleFetch(cpu);
    return;
  }

  // PUSH / POP
  if ((op & 0xcf) === 0xc5) {
    const rp = (op >> 4) & 3;
    const val = rp === 2 && idxMode ? getHL() : getRP(cpu, rp, true);
    cpu.lastInstr = `PUSH ${['BC', 'DE', idxMode ?? 'HL', 'AF'][rp]}`;
    pushStack16(cpu, val, (c) => scheduleFetch(c));
    return;
  }
  if ((op & 0xcf) === 0xc1) {
    const rp = (op >> 4) & 3;
    cpu.lastInstr = `POP ${['BC', 'DE', idxMode ?? 'HL', 'AF'][rp]}`;
    popStack16(cpu, (c, w) => {
      if (rp === 2 && idxMode) setHL(w);
      else setRP(c, rp, w, true);
      scheduleFetch(c);
    });
    return;
  }

  // Conditional JP / CALL / RET
  if ((op & 0xc7) === 0xc2) {
    const cc = (op >> 3) & 7;
    fetchWord(cpu, (c, nn) => {
      c.lastInstr = `JP cc,$${hex(nn, 4)}`;
      if (condTrue(c, cc)) c.pc = nn;
      scheduleFetch(c);
    });
    return;
  }
  if ((op & 0xc7) === 0xc4) {
    const cc = (op >> 3) & 7;
    fetchWord(cpu, (c, nn) => {
      c.lastInstr = `CALL cc,$${hex(nn, 4)}`;
      if (condTrue(c, cc)) {
        pushStack16(c, c.pc, (cc2) => {
          cc2.pc = nn;
          scheduleFetch(cc2);
        });
      } else {
        scheduleFetch(c);
      }
    });
    return;
  }
  if ((op & 0xc7) === 0xc0) {
    const cc = (op >> 3) & 7;
    cpu.lastInstr = 'RET cc';
    if (condTrue(cpu, cc)) {
      popStack16(cpu, (c, w) => {
        c.pc = w;
        scheduleFetch(c);
      });
    } else {
      scheduleFetch(cpu);
    }
    return;
  }
  if ((op & 0xc7) === 0xc7) {
    // RST p
    const vec = op & 0x38;
    cpu.lastInstr = `RST $${hex(vec, 2)}`;
    pushStack16(cpu, cpu.pc, (c) => {
      c.pc = vec;
      scheduleFetch(c);
    });
    return;
  }

  // Remaining specific opcodes
  switch (op) {
    case 0x00:
      cpu.lastInstr = 'NOP';
      break;
    case 0x02:
      cpu.lastInstr = 'LD (BC),A';
      pushWrite(cpu, (cpu.b << 8) | cpu.c, cpu.a, (c) => scheduleFetch(c));
      return;
    case 0x0a:
      cpu.lastInstr = 'LD A,(BC)';
      pushRead(cpu, (cpu.b << 8) | cpu.c, false, (c, v) => {
        c.a = v;
        scheduleFetch(c);
      });
      return;
    case 0x12:
      cpu.lastInstr = 'LD (DE),A';
      pushWrite(cpu, (cpu.d << 8) | cpu.e, cpu.a, (c) => scheduleFetch(c));
      return;
    case 0x1a:
      cpu.lastInstr = 'LD A,(DE)';
      pushRead(cpu, (cpu.d << 8) | cpu.e, false, (c, v) => {
        c.a = v;
        scheduleFetch(c);
      });
      return;
    case 0x32:
      fetchWord(cpu, (c, nn) => {
        c.lastInstr = `LD ($${hex(nn, 4)}),A`;
        pushWrite(c, nn, c.a, (cc) => scheduleFetch(cc));
      });
      return;
    case 0x3a:
      fetchWord(cpu, (c, nn) => {
        c.lastInstr = `LD A,($${hex(nn, 4)})`;
        pushRead(c, nn, false, (cc, v) => {
          cc.a = v;
          scheduleFetch(cc);
        });
      });
      return;
    case 0x22:
      fetchWord(cpu, (c, nn) => {
        const w = getHL();
        c.lastInstr = `LD ($${hex(nn, 4)}),HL`;
        pushWrite(c, nn, w & 0xff);
        pushWrite(c, (nn + 1) & 0xffff, (w >> 8) & 0xff, (cc) => scheduleFetch(cc));
      });
      return;
    case 0x2a:
      fetchWord(cpu, (c, nn) => {
        c.lastInstr = `LD HL,($${hex(nn, 4)})`;
        let lo = 0;
        pushRead(c, nn, false, (_cc, v) => {
          lo = v;
        });
        pushRead(c, (nn + 1) & 0xffff, false, (cc, hi) => {
          setHL((hi << 8) | lo);
          scheduleFetch(cc);
        });
      });
      return;
    case 0x07: {
      // RLCA
      const b7 = (cpu.a >> 7) & 1;
      cpu.a = ((cpu.a << 1) | b7) & 0xff;
      cpu.f = (cpu.f & (F_S | F_Z | F_PV)) | (b7 ? F_C : 0);
      cpu.lastInstr = 'RLCA';
      break;
    }
    case 0x0f: {
      // RRCA
      const b0 = cpu.a & 1;
      cpu.a = ((cpu.a >> 1) | (b0 << 7)) & 0xff;
      cpu.f = (cpu.f & (F_S | F_Z | F_PV)) | (b0 ? F_C : 0);
      cpu.lastInstr = 'RRCA';
      break;
    }
    case 0x17: {
      // RLA
      const b7 = (cpu.a >> 7) & 1;
      cpu.a = ((cpu.a << 1) | (cpu.f & F_C ? 1 : 0)) & 0xff;
      cpu.f = (cpu.f & (F_S | F_Z | F_PV)) | (b7 ? F_C : 0);
      cpu.lastInstr = 'RLA';
      break;
    }
    case 0x1f: {
      // RRA
      const b0 = cpu.a & 1;
      cpu.a = ((cpu.a >> 1) | (cpu.f & F_C ? 0x80 : 0)) & 0xff;
      cpu.f = (cpu.f & (F_S | F_Z | F_PV)) | (b0 ? F_C : 0);
      cpu.lastInstr = 'RRA';
      break;
    }
    case 0x2f:
      cpu.a = (~cpu.a) & 0xff;
      cpu.f |= F_H | F_N;
      cpu.lastInstr = 'CPL';
      break;
    case 0x37:
      cpu.f = (cpu.f & (F_S | F_Z | F_PV)) | F_C;
      cpu.lastInstr = 'SCF';
      break;
    case 0x3f:
      cpu.f = (cpu.f & (F_S | F_Z | F_PV)) | (cpu.f & F_C ? 0 : F_C);
      cpu.lastInstr = 'CCF';
      break;
    case 0x08: {
      const ta = cpu.a;
      const tf = cpu.f;
      cpu.a = cpu.a2;
      cpu.f = cpu.f2;
      cpu.a2 = ta;
      cpu.f2 = tf;
      cpu.lastInstr = "EX AF,AF'";
      break;
    }
    case 0xd9: {
      [cpu.b, cpu.b2] = [cpu.b2, cpu.b];
      [cpu.c, cpu.c2] = [cpu.c2, cpu.c];
      [cpu.d, cpu.d2] = [cpu.d2, cpu.d];
      [cpu.e, cpu.e2] = [cpu.e2, cpu.e];
      [cpu.h, cpu.h2] = [cpu.h2, cpu.h];
      [cpu.l, cpu.l2] = [cpu.l2, cpu.l];
      cpu.lastInstr = 'EXX';
      break;
    }
    case 0xeb: {
      [cpu.d, cpu.h] = [cpu.h, cpu.d];
      [cpu.e, cpu.l] = [cpu.l, cpu.e];
      cpu.lastInstr = 'EX DE,HL';
      break;
    }
    case 0x10: // DJNZ
      fetchByte(cpu, (c, d) => {
        c.b = (c.b - 1) & 0xff;
        const off = d < 128 ? d : d - 256;
        const tgt = (c.pc + off) & 0xffff;
        c.lastInstr = `DJNZ $${hex(tgt, 4)}`;
        if (c.b !== 0) c.pc = tgt;
        scheduleFetch(c);
      });
      return;
    case 0x18: // JR e
    case 0x20: // JR NZ
    case 0x28: // JR Z
    case 0x30: // JR NC
    case 0x38: // JR C
      fetchByte(cpu, (c, d) => {
        const off = d < 128 ? d : d - 256;
        const tgt = (c.pc + off) & 0xffff;
        const take =
          op === 0x18 ||
          (op === 0x20 && !(c.f & F_Z)) ||
          (op === 0x28 && Boolean(c.f & F_Z)) ||
          (op === 0x30 && !(c.f & F_C)) ||
          (op === 0x38 && Boolean(c.f & F_C));
        c.lastInstr = `JR $${hex(tgt, 4)}`;
        if (take) c.pc = tgt;
        scheduleFetch(c);
      });
      return;
    case 0xc3: // JP nn
      fetchWord(cpu, (c, nn) => {
        c.lastInstr = `JP $${hex(nn, 4)}`;
        c.pc = nn;
        scheduleFetch(c);
      });
      return;
    case 0xe9: // JP (HL)
      cpu.pc = getHL();
      cpu.lastInstr = 'JP (HL)';
      break;
    case 0xcd: // CALL nn
      fetchWord(cpu, (c, nn) => {
        c.lastInstr = `CALL $${hex(nn, 4)}`;
        pushStack16(c, c.pc, (cc) => {
          cc.pc = nn;
          scheduleFetch(cc);
        });
      });
      return;
    case 0xc9: // RET
      cpu.lastInstr = 'RET';
      popStack16(cpu, (c, w) => {
        c.pc = w;
        scheduleFetch(c);
      });
      return;
    case 0xd3: // OUT (n), A
      fetchByte(cpu, (c, port) => {
        c.lastInstr = `OUT ($${hex(port, 2)}),A`;
        pushIoWrite(c, (c.a << 8) | port, c.a, (cc) => scheduleFetch(cc));
      });
      return;
    case 0xdb: // IN A, (n)
      fetchByte(cpu, (c, port) => {
        c.lastInstr = `IN A,($${hex(port, 2)})`;
        pushIoRead(c, (c.a << 8) | port, (cc, v) => {
          cc.a = v;
          scheduleFetch(cc);
        });
      });
      return;
    case 0xf3:
      cpu.iff1 = false;
      cpu.iff2 = false;
      cpu.lastInstr = 'DI';
      break;
    case 0xfb:
      cpu.iff1 = true;
      cpu.iff2 = true;
      cpu.lastInstr = 'EI';
      break;
    case 0xf9:
      cpu.sp = getHL();
      cpu.lastInstr = 'LD SP,HL';
      break;
    default:
      cpu.lastInstr = `OP $${hex(op, 2)}`;
      break;
  }
  scheduleFetch(cpu);
}

function resetZ80(cpu: CpuZ80): void {
  cpu.a = 0;
  cpu.f = 0;
  cpu.b = 0;
  cpu.c = 0;
  cpu.d = 0;
  cpu.e = 0;
  cpu.h = 0;
  cpu.l = 0;
  cpu.ix = 0;
  cpu.iy = 0;
  cpu.sp = 0xffff;
  cpu.pc = 0x0000;
  cpu.i = 0;
  cpu.r = 0;
  cpu.iff1 = false;
  cpu.iff2 = false;
  cpu.im = 0;
  cpu.halted = false;
  cpu.queue = [];
  cpu.activeBus = null;
  cpu.cbar = 0xf0;
  cpu.cbr = 0x00;
  cpu.bbr = 0x00;
  cpu.icr = 0x00;
  cpu.lastInstr = 'RESET ($0000)';
  scheduleFetch(cpu);
}

export function stepCpuZ80(
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
  config: Record<string, unknown>,
  ctx: RetroStepContext,
  isZ180: boolean,
): Record<string, LogicLevel> {
  let cpu = state._cpuZ80 as CpuZ80 | undefined;
  if (!cpu) {
    cpu = {
      isZ180,
      a: 0,
      f: 0,
      b: 0,
      c: 0,
      d: 0,
      e: 0,
      h: 0,
      l: 0,
      a2: 0,
      f2: 0,
      b2: 0,
      c2: 0,
      d2: 0,
      e2: 0,
      h2: 0,
      l2: 0,
      ix: 0,
      iy: 0,
      sp: 0xffff,
      pc: 0,
      i: 0,
      r: 0,
      iff1: false,
      iff2: false,
      im: 0,
      halted: false,
      cycles: 0,
      lastInstr: 'RESET',
      prevClk: false,
      prevNmi: true,
      nmiPending: false,
      queue: [],
      activeBus: null,
      lastPhysAddr: 0,
      lastData: 0,
      cbar: 0xf0,
      cbr: 0,
      bbr: 0,
      icr: 0,
      asciTxLog: '',
      asciRxQueue: [],
      asciStat0: 0x02,
      lastRxSeq: 0,
    };
    resetZ80(cpu);
    state._cpuZ80 = cpu;
  }

  // Check if user pushed serial input to Z180 internal ASCI0
  if (isZ180 && config._rxSeq && Number(config._rxSeq) !== cpu.lastRxSeq) {
    cpu.lastRxSeq = Number(config._rxSeq);
    const txt = String(config._rxPayload ?? '');
    for (let i = 0; i < txt.length; i++) cpu.asciRxQueue.push(txt.charCodeAt(i) & 0xff);
  }

  const out: Record<string, LogicLevel> = {};
  const clk = isHigh(inputs, 'CLK');
  const inReset = isActiveLow(inputs, '/RESET');
  const intLow = isActiveLow(inputs, isZ180 ? '/INT0' : '/INT');
  const nmiHigh = !isActiveLow(inputs, '/NMI');

  if (cpu.prevNmi && !nmiHigh) cpu.nmiPending = true;
  cpu.prevNmi = nmiHigh;

  if (inReset) {
    resetZ80(cpu);
  } else if (!cpu.prevClk && clk) {
    if (cpu.halted && (cpu.nmiPending || (intLow && cpu.iff1))) {
      cpu.halted = false;
    }
    if (!cpu.activeBus && cpu.queue.length === 0 && !cpu.halted) {
      if (cpu.nmiPending) {
        cpu.nmiPending = false;
        cpu.iff1 = false;
        pushStack16(cpu, cpu.pc, (c) => {
          c.pc = 0x0066;
          scheduleFetch(c);
        });
      } else if (intLow && cpu.iff1) {
        cpu.iff1 = false;
        cpu.iff2 = false;
        pushStack16(cpu, cpu.pc, (c) => {
          c.pc = 0x0038;
          scheduleFetch(c);
        });
      } else {
        scheduleFetch(cpu);
      }
    }
    cpu.activeBus = cpu.queue.shift() ?? null;
    if (cpu.activeBus) {
      cpu.cycles++;
      cpu.lastPhysAddr =
        cpu.activeBus.kind === 'ioread' || cpu.activeBus.kind === 'iowrite'
          ? cpu.activeBus.addr & 0xffff
          : translateZ180Addr(cpu, cpu.activeBus.addr);
      if (cpu.activeBus.kind === 'write' || cpu.activeBus.kind === 'iowrite') {
        cpu.lastData = cpu.activeBus.data;
      }
    }
  } else if (cpu.prevClk && !clk) {
    if (cpu.activeBus) {
      const step = cpu.activeBus;
      cpu.activeBus = null;
      if (step.kind === 'read' || step.kind === 'ioread') {
        const val = readBus(inputs, 'D', 8);
        cpu.lastData = val;
        step.onDone(cpu, val);
      } else {
        step.onDone(cpu, step.data);
      }
    }
  }
  cpu.prevClk = clk;

  writeBus(out, 'A', isZ180 ? 20 : 16, cpu.lastPhysAddr);
  out['/HALT'] = cpu.halted ? '0' : '1';
  if (clk && cpu.activeBus) {
    const isIo = cpu.activeBus.kind === 'ioread' || cpu.activeBus.kind === 'iowrite';
    const isRd = cpu.activeBus.kind === 'read' || cpu.activeBus.kind === 'ioread';
    out['/MREQ'] = isIo ? '1' : '0';
    out['/IORQ'] = isIo ? '0' : '1';
    out['/RD'] = isRd ? '0' : '1';
    out['/WR'] = isRd ? '1' : '0';
    out['/M1'] = cpu.activeBus.m1 ? '0' : '1';
    if (!isRd) {
      writeBus(out, 'D', 8, cpu.activeBus.data);
    }
  } else {
    out['/MREQ'] = '1';
    out['/IORQ'] = '1';
    out['/RD'] = '1';
    out['/WR'] = '1';
    out['/M1'] = '1';
  }

  if (isZ180) {
    out.TXA0 = '1';
    const uart: UartDebugState = {
      chip: 'Z180 ASCI0',
      txLog: cpu.asciTxLog,
      rxQueueLen: cpu.asciRxQueue.length,
      statusHex: `$${hex((cpu.asciRxQueue.length > 0 ? 0x80 : 0) | 0x02, 2)}`,
      irqActive: false,
    };
    state._uartDebug = uart;
  }

  const f = cpu.f;
  const flags =
    (f & F_S ? 'S' : 's') +
    (f & F_Z ? 'Z' : 'z') +
    '-' +
    (f & F_H ? 'H' : 'h') +
    '-' +
    (f & F_PV ? 'P' : 'p') +
    (f & F_N ? 'N' : 'n') +
    (f & F_C ? 'C' : 'c');

  const debug: CpuDebugState = {
    arch: isZ180 ? 'Z180' : 'Z80',
    pc: `$${hex(cpu.pc, 4)}`,
    lastInstr: cpu.lastInstr,
    busOp: inReset
      ? 'RESET'
      : cpu.halted
        ? 'HALT'
        : cpu.activeBus
          ? cpu.activeBus.kind.toUpperCase()
          : 'IDLE',
    busAddr: `$${hex(cpu.lastPhysAddr, isZ180 ? 5 : 4)}`,
    busData: `$${hex(cpu.lastData, 2)}`,
    cycles: cpu.cycles,
    halted: cpu.halted,
    registers: [
      { name: 'AF', value: `$${hex((cpu.a << 8) | cpu.f, 4)}` },
      { name: 'BC', value: `$${hex((cpu.b << 8) | cpu.c, 4)}` },
      { name: 'DE', value: `$${hex((cpu.d << 8) | cpu.e, 4)}` },
      { name: 'HL', value: `$${hex((cpu.h << 8) | cpu.l, 4)}` },
      { name: 'IX', value: `$${hex(cpu.ix, 4)}` },
      { name: 'SP', value: `$${hex(cpu.sp, 4)}` },
      ...(isZ180 ? [{ name: 'MMU', value: `${hex(cpu.cbr, 2)}/${hex(cpu.bbr, 2)}` }] : []),
    ],
    flags,
  };
  state._cpuDebug = debug;

  return out;
}
