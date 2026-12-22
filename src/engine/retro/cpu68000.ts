import { LogicLevel } from '../../types/circuit';
import {
  CpuDebugState,
  RetroStepContext,
  hex,
  isActiveLow,
  isActiveLowOrFloat,
  isHigh,
  readBus,
  writeBus,
} from './busHelpers';

interface M68kBusStep {
  kind: 'read' | 'write';
  addr: number; // byte address
  size: 1 | 2;
  data: number; // 16-bit bus value (for byte writes, duplicated or placed on upper/lower byte)
  uds: boolean;
  lds: boolean;
  onDone: (cpu: Cpu68000, val: number) => void;
}

interface Cpu68000 {
  d: Uint32Array;
  a: Uint32Array;
  pc: number;
  sr: number; // bits: 4=X, 3=N, 2=Z, 1=V, 0=C; bit 13=S
  cycles: number;
  halted: boolean;
  lastInstr: string;
  prevClk: boolean;
  queue: M68kBusStep[];
  activeBus: M68kBusStep | null;
  lastAddr: number;
  lastData: number;
}

const SR_C = 0x0001;
const SR_V = 0x0002;
const SR_Z = 0x0004;
const SR_N = 0x0008;
const SR_X = 0x0010;
const SR_S = 0x2000;

function maskSize(val: number, size: 1 | 2 | 4): number {
  if (size === 1) return val & 0xff;
  if (size === 2) return val & 0xffff;
  return val >>> 0;
}

function signExtend(val: number, size: 1 | 2 | 4): number {
  if (size === 1) return (val << 24) >> 24;
  if (size === 2) return (val << 16) >> 16;
  return val | 0;
}

function setNZ(cpu: Cpu68000, val: number, size: 1 | 2 | 4): void {
  const m = maskSize(val, size);
  const signBit = size === 1 ? 0x80 : size === 2 ? 0x8000 : 0x80000000;
  cpu.sr &= ~(SR_N | SR_Z | SR_V | SR_C);
  if (m === 0) cpu.sr |= SR_Z;
  if ((m & signBit) !== 0) cpu.sr |= SR_N;
}

function writeDn(cpu: Cpu68000, reg: number, val: number, size: 1 | 2 | 4): void {
  const r = reg & 7;
  if (size === 1) cpu.d[r] = ((cpu.d[r] & 0xffffff00) | (val & 0xff)) >>> 0;
  else if (size === 2) cpu.d[r] = ((cpu.d[r] & 0xffff0000) | (val & 0xffff)) >>> 0;
  else cpu.d[r] = val >>> 0;
}

function pushRead16(cpu: Cpu68000, addr: number, onDone: (c: Cpu68000, word: number) => void): void {
  cpu.queue.push({
    kind: 'read',
    addr: addr & 0xfffffe,
    size: 2,
    data: 0,
    uds: true,
    lds: true,
    onDone,
  });
}

function pushReadByte(cpu: Cpu68000, addr: number, onDone: (c: Cpu68000, byte: number) => void): void {
  const isEven = (addr & 1) === 0;
  cpu.queue.push({
    kind: 'read',
    addr: addr & 0xfffffe,
    size: 1,
    data: 0,
    uds: isEven,
    lds: !isEven,
    onDone: (c, busWord) => {
      onDone(c, isEven ? (busWord >> 8) & 0xff : busWord & 0xff);
    },
  });
}

function pushReadMem(
  cpu: Cpu68000,
  addr: number,
  size: 1 | 2 | 4,
  onDone: (c: Cpu68000, val: number) => void,
): void {
  if (size === 1) {
    pushReadByte(cpu, addr, onDone);
  } else if (size === 2) {
    pushRead16(cpu, addr, onDone);
  } else {
    let hi = 0;
    pushRead16(cpu, addr, (_c, w) => {
      hi = w;
    });
    pushRead16(cpu, (addr + 2) & 0xffffff, (c, lo) => {
      onDone(c, (((hi << 16) | lo) >>> 0));
    });
  }
}

function pushWrite16(cpu: Cpu68000, addr: number, word: number, onDone?: (c: Cpu68000) => void): void {
  cpu.queue.push({
    kind: 'write',
    addr: addr & 0xfffffe,
    size: 2,
    data: word & 0xffff,
    uds: true,
    lds: true,
    onDone: (c) => {
      if (onDone) onDone(c);
    },
  });
}

function pushWriteByte(cpu: Cpu68000, addr: number, byte: number, onDone?: (c: Cpu68000) => void): void {
  const b = byte & 0xff;
  const isEven = (addr & 1) === 0;
  cpu.queue.push({
    kind: 'write',
    addr: addr & 0xfffffe,
    size: 1,
    data: (b << 8) | b,
    uds: isEven,
    lds: !isEven,
    onDone: (c) => {
      if (onDone) onDone(c);
    },
  });
}

function pushWriteMem(
  cpu: Cpu68000,
  addr: number,
  size: 1 | 2 | 4,
  val: number,
  onDone?: (c: Cpu68000) => void,
): void {
  if (size === 1) {
    pushWriteByte(cpu, addr, val, onDone);
  } else if (size === 2) {
    pushWrite16(cpu, addr, val, onDone);
  } else {
    pushWrite16(cpu, addr, (val >>> 16) & 0xffff);
    pushWrite16(cpu, (addr + 2) & 0xffffff, val & 0xffff, onDone);
  }
}

function fetchWord(cpu: Cpu68000, onDone: (c: Cpu68000, w: number) => void): void {
  const pc = cpu.pc & 0xfffffe;
  cpu.pc = (pc + 2) & 0xffffff;
  pushRead16(cpu, pc, onDone);
}

function fetchLong(cpu: Cpu68000, onDone: (c: Cpu68000, l: number) => void): void {
  let hi = 0;
  fetchWord(cpu, (_c, w) => {
    hi = w;
  });
  fetchWord(cpu, (c, lo) => {
    onDone(c, (((hi << 16) | lo) >>> 0));
  });
}

interface ResolvedEA {
  kind: 'dn' | 'an' | 'mem' | 'imm';
  reg?: number;
  addr?: number;
  immVal?: number;
}

function resolveEA(
  cpu: Cpu68000,
  mode: number,
  reg: number,
  size: 1 | 2 | 4,
  onDone: (c: Cpu68000, ea: ResolvedEA) => void,
): void {
  const stepAmt = size === 1 && reg === 7 ? 2 : size;
  switch (mode & 7) {
    case 0:
      onDone(cpu, { kind: 'dn', reg: reg & 7 });
      return;
    case 1:
      onDone(cpu, { kind: 'an', reg: reg & 7 });
      return;
    case 2:
      onDone(cpu, { kind: 'mem', addr: cpu.a[reg & 7] & 0xffffff });
      return;
    case 3: {
      const addr = cpu.a[reg & 7] & 0xffffff;
      cpu.a[reg & 7] = (cpu.a[reg & 7] + stepAmt) >>> 0;
      onDone(cpu, { kind: 'mem', addr });
      return;
    }
    case 4: {
      cpu.a[reg & 7] = (cpu.a[reg & 7] - stepAmt) >>> 0;
      onDone(cpu, { kind: 'mem', addr: cpu.a[reg & 7] & 0xffffff });
      return;
    }
    case 5: {
      fetchWord(cpu, (c, d16) => {
        const disp = (d16 << 16) >> 16;
        onDone(c, { kind: 'mem', addr: (c.a[reg & 7] + disp) & 0xffffff });
      });
      return;
    }
    case 7: {
      if (reg === 0) {
        fetchWord(cpu, (c, w) => {
          const addr = ((w << 16) >> 16) & 0xffffff;
          onDone(c, { kind: 'mem', addr });
        });
        return;
      }
      if (reg === 1) {
        fetchLong(cpu, (c, l) => onDone(c, { kind: 'mem', addr: l & 0xffffff }));
        return;
      }
      if (reg === 2) {
        const basePc = cpu.pc;
        fetchWord(cpu, (c, d16) => {
          const disp = (d16 << 16) >> 16;
          onDone(c, { kind: 'mem', addr: (basePc + disp) & 0xffffff });
        });
        return;
      }
      if (reg === 4) {
        if (size === 4) {
          fetchLong(cpu, (c, l) => onDone(c, { kind: 'imm', immVal: l >>> 0 }));
        } else {
          fetchWord(cpu, (c, w) =>
            onDone(c, { kind: 'imm', immVal: size === 1 ? w & 0xff : w & 0xffff }),
          );
        }
        return;
      }
      onDone(cpu, { kind: 'imm', immVal: 0 });
      return;
    }
    default:
      onDone(cpu, { kind: 'imm', immVal: 0 });
  }
}

function readEA(
  cpu: Cpu68000,
  ea: ResolvedEA,
  size: 1 | 2 | 4,
  onDone: (c: Cpu68000, val: number) => void,
): void {
  if (ea.kind === 'dn') onDone(cpu, maskSize(cpu.d[ea.reg!], size));
  else if (ea.kind === 'an') onDone(cpu, maskSize(cpu.a[ea.reg!], size));
  else if (ea.kind === 'imm') onDone(cpu, maskSize(ea.immVal ?? 0, size));
  else pushReadMem(cpu, ea.addr ?? 0, size, onDone);
}

function writeEA(
  cpu: Cpu68000,
  ea: ResolvedEA,
  size: 1 | 2 | 4,
  val: number,
  onDone: (c: Cpu68000) => void,
): void {
  if (ea.kind === 'dn') {
    writeDn(cpu, ea.reg!, val, size);
    onDone(cpu);
  } else if (ea.kind === 'an') {
    cpu.a[ea.reg!] = (size === 2 ? signExtend(val, 2) : val) >>> 0;
    onDone(cpu);
  } else if (ea.kind === 'mem') {
    pushWriteMem(cpu, ea.addr ?? 0, size, val, onDone);
  } else {
    onDone(cpu);
  }
}

function testCc(cpu: Cpu68000, cc: number): boolean {
  const c = Boolean(cpu.sr & SR_C);
  const v = Boolean(cpu.sr & SR_V);
  const z = Boolean(cpu.sr & SR_Z);
  const n = Boolean(cpu.sr & SR_N);
  switch (cc & 0xf) {
    case 0x0:
      return true; // T / BRA
    case 0x1:
      return false; // F
    case 0x2:
      return !c && !z; // HI
    case 0x3:
      return c || z; // LS
    case 0x4:
      return !c; // CC
    case 0x5:
      return c; // CS
    case 0x6:
      return !z; // NE
    case 0x7:
      return z; // EQ
    case 0x8:
      return !v; // VC
    case 0x9:
      return v; // VS
    case 0xa:
      return !n; // PL
    case 0xb:
      return n; // MI
    case 0xc:
      return n === v; // GE
    case 0xd:
      return n !== v; // LT
    case 0xe:
      return !z && n === v; // GT
    default:
      return z || n !== v; // LE
  }
}

function doAddSub(cpu: Cpu68000, dst: number, src: number, size: 1 | 2 | 4, isSub: boolean): number {
  const a = maskSize(dst, size);
  const b = maskSize(src, size);
  const res = isSub ? a - b : a + b;
  const masked = maskSize(res, size);
  const signBit = size === 1 ? 0x80 : size === 2 ? 0x8000 : 0x80000000;
  const carry = isSub ? a < b : res > (size === 1 ? 0xff : size === 2 ? 0xffff : 0xffffffff);
  const overflow = isSub
    ? (((a ^ b) & (a ^ masked) & signBit) !== 0)
    : ((~(a ^ b) & (a ^ masked) & signBit) !== 0);

  cpu.sr &= ~(SR_X | SR_N | SR_Z | SR_V | SR_C);
  if (masked === 0) cpu.sr |= SR_Z;
  if ((masked & signBit) !== 0) cpu.sr |= SR_N;
  if (carry) cpu.sr |= SR_C | SR_X;
  if (overflow) cpu.sr |= SR_V;
  return masked;
}

function scheduleFetch(cpu: Cpu68000): void {
  if (cpu.halted) return;
  fetchWord(cpu, (c, op) => decodeOp(c, op));
}

function decodeOp(cpu: Cpu68000, op: number): void {
  const top4 = (op >> 12) & 0xf;
  const srcMode = (op >> 3) & 7;
  const srcReg = op & 7;

  // NOP / RTS / RTE / STOP / RESET
  if (op === 0x4e71) {
    cpu.lastInstr = 'NOP';
    scheduleFetch(cpu);
    return;
  }
  if (op === 0x4e75) {
    cpu.lastInstr = 'RTS';
    const sp = cpu.a[7];
    cpu.a[7] = (sp + 4) >>> 0;
    pushReadMem(cpu, sp, 4, (c, retPc) => {
      c.pc = retPc & 0xffffff;
      scheduleFetch(c);
    });
    return;
  }
  if (op === 0x4e72) {
    fetchWord(cpu, (c, newSr) => {
      c.sr = newSr;
      c.halted = true;
      c.lastInstr = `STOP #$${hex(newSr, 4)}`;
    });
    return;
  }

  // MOVEQ #data8, Dn (0111 rrr 0 dddddddd)
  if (top4 === 0x7 && ((op >> 8) & 1) === 0) {
    const dn = (op >> 9) & 7;
    const imm = signExtend(op & 0xff, 1) >>> 0;
    cpu.d[dn] = imm;
    setNZ(cpu, imm, 4);
    cpu.lastInstr = `MOVEQ #$${hex(op & 0xff, 2)},D${dn}`;
    scheduleFetch(cpu);
    return;
  }

  // MOVE.B (1), MOVE.L (2), MOVE.W (3)
  if (top4 === 0x1 || top4 === 0x2 || top4 === 0x3) {
    const size: 1 | 2 | 4 = top4 === 0x1 ? 1 : top4 === 0x3 ? 2 : 4;
    const dstReg = (op >> 9) & 7;
    const dstMode = (op >> 6) & 7;
    cpu.lastInstr = `MOVE.${size === 1 ? 'B' : size === 2 ? 'W' : 'L'}`;
    resolveEA(cpu, srcMode, srcReg, size, (c, sEA) => {
      readEA(c, sEA, size, (cc, val) => {
        resolveEA(cc, dstMode, dstReg, size, (ccc, dEA) => {
          if (dEA.kind !== 'an') setNZ(ccc, val, size);
          writeEA(ccc, dEA, size, val, (cccc) => scheduleFetch(cccc));
        });
      });
    });
    return;
  }

  // Bcc / BRA / BSR (0110 cccc dddddddd)
  if (top4 === 0x6) {
    const cc = (op >> 8) & 0xf;
    const disp8 = op & 0xff;
    const basePc = cpu.pc;
    const finishBranch = (c: Cpu68000, disp: number) => {
      const target = (basePc + disp) & 0xffffff;
      if (cc === 0x1) {
        // BSR
        c.lastInstr = `BSR $${hex(target, 6)}`;
        c.a[7] = (c.a[7] - 4) >>> 0;
        pushWriteMem(c, c.a[7], 4, c.pc, (cc2) => {
          cc2.pc = target;
          scheduleFetch(cc2);
        });
      } else {
        c.lastInstr = `${cc === 0 ? 'BRA' : 'Bcc'} $${hex(target, 6)}`;
        if (testCc(c, cc)) c.pc = target;
        scheduleFetch(c);
      }
    };
    if (disp8 === 0) {
      fetchWord(cpu, (c, w) => finishBranch(c, (w << 16) >> 16));
    } else {
      finishBranch(cpu, (disp8 << 24) >> 24);
    }
    return;
  }

  // ADDQ / SUBQ / DBcc (0101)
  if (top4 === 0x5) {
    if (((op >> 3) & 0x1f) === 0x19) {
      // DBcc Dn, disp16
      const cc = (op >> 8) & 0xf;
      const dn = op & 7;
      const basePc = cpu.pc;
      fetchWord(cpu, (c, w) => {
        const disp = (w << 16) >> 16;
        c.lastInstr = `DBcc D${dn},$${hex((basePc + disp) & 0xffffff, 6)}`;
        if (!testCc(c, cc)) {
          const lo = ((c.d[dn] & 0xffff) - 1) & 0xffff;
          c.d[dn] = ((c.d[dn] & 0xffff0000) | lo) >>> 0;
          if (lo !== 0xffff) {
            c.pc = (basePc + disp) & 0xffffff;
          }
        }
        scheduleFetch(c);
      });
      return;
    }
    const szBits = (op >> 6) & 3;
    const size: 1 | 2 | 4 = szBits === 0 ? 1 : szBits === 1 ? 2 : 4;
    const isSub = Boolean((op >> 8) & 1);
    const data = ((op >> 9) & 7) || 8;
    cpu.lastInstr = `${isSub ? 'SUBQ' : 'ADDQ'} #${data}`;
    resolveEA(cpu, srcMode, srcReg, size, (c, ea) => {
      readEA(c, ea, size, (cc, v) => {
        if (ea.kind === 'an') {
          const res = (isSub ? cc.a[ea.reg!] - data : cc.a[ea.reg!] + data) >>> 0;
          cc.a[ea.reg!] = res;
          scheduleFetch(cc);
        } else {
          const res = doAddSub(cc, v, data, size, isSub);
          writeEA(cc, ea, size, res, (ccc) => scheduleFetch(ccc));
        }
      });
    });
    return;
  }

  // 0x4xxx: LEA, CLR, TST, NOT, NEG, SWAP, EXT, JMP, JSR
  if (top4 === 0x4) {
    if ((op & 0x01c0) === 0x01c0) {
      // LEA <ea>, An
      const an = (op >> 9) & 7;
      resolveEA(cpu, srcMode, srcReg, 4, (c, ea) => {
        c.a[an] = (ea.addr ?? 0) >>> 0;
        c.lastInstr = `LEA $${hex(c.a[an], 6)},A${an}`;
        scheduleFetch(c);
      });
      return;
    }
    if ((op & 0xffc0) === 0x4ec0) {
      // JMP <ea>
      resolveEA(cpu, srcMode, srcReg, 4, (c, ea) => {
        c.pc = (ea.addr ?? 0) & 0xffffff;
        c.lastInstr = `JMP $${hex(c.pc, 6)}`;
        scheduleFetch(c);
      });
      return;
    }
    if ((op & 0xffc0) === 0x4e80) {
      // JSR <ea>
      resolveEA(cpu, srcMode, srcReg, 4, (c, ea) => {
        const tgt = (ea.addr ?? 0) & 0xffffff;
        c.lastInstr = `JSR $${hex(tgt, 6)}`;
        c.a[7] = (c.a[7] - 4) >>> 0;
        pushWriteMem(c, c.a[7], 4, c.pc, (cc) => {
          cc.pc = tgt;
          scheduleFetch(cc);
        });
      });
      return;
    }
    if ((op & 0xff00) === 0x4200) {
      // CLR
      const szBits = (op >> 6) & 3;
      const size: 1 | 2 | 4 = szBits === 0 ? 1 : szBits === 1 ? 2 : 4;
      cpu.lastInstr = 'CLR';
      resolveEA(cpu, srcMode, srcReg, size, (c, ea) => {
        setNZ(c, 0, size);
        writeEA(c, ea, size, 0, (cc) => scheduleFetch(cc));
      });
      return;
    }
    if ((op & 0xff00) === 0x4a00) {
      // TST
      const szBits = (op >> 6) & 3;
      const size: 1 | 2 | 4 = szBits === 0 ? 1 : szBits === 1 ? 2 : 4;
      cpu.lastInstr = 'TST';
      resolveEA(cpu, srcMode, srcReg, size, (c, ea) => {
        readEA(c, ea, size, (cc, v) => {
          setNZ(cc, v, size);
          scheduleFetch(cc);
        });
      });
      return;
    }
    if ((op & 0xff00) === 0x4600 || (op & 0xff00) === 0x4400) {
      // NOT / NEG
      const isNeg = (op & 0xff00) === 0x4400;
      const szBits = (op >> 6) & 3;
      const size: 1 | 2 | 4 = szBits === 0 ? 1 : szBits === 1 ? 2 : 4;
      cpu.lastInstr = isNeg ? 'NEG' : 'NOT';
      resolveEA(cpu, srcMode, srcReg, size, (c, ea) => {
        readEA(c, ea, size, (cc, v) => {
          const res = isNeg ? doAddSub(cc, 0, v, size, true) : maskSize(~v, size);
          if (!isNeg) setNZ(cc, res, size);
          writeEA(cc, ea, size, res, (ccc) => scheduleFetch(ccc));
        });
      });
      return;
    }
    if ((op & 0xfff8) === 0x4840) {
      // SWAP Dn
      const dn = op & 7;
      const v = cpu.d[dn];
      cpu.d[dn] = (((v & 0xffff) << 16) | ((v >>> 16) & 0xffff)) >>> 0;
      setNZ(cpu, cpu.d[dn], 4);
      cpu.lastInstr = `SWAP D${dn}`;
      scheduleFetch(cpu);
      return;
    }
  }

  // Immediate ALU: ORI (00), ANDI (02), SUBI (04), ADDI (06), EORI (0A), CMPI (0C)
  if (top4 === 0x0) {
    const sub = (op >> 8) & 0xf;
    if ([0x0, 0x2, 0x4, 0x6, 0xa, 0xc].includes(sub)) {
      const szBits = (op >> 6) & 3;
      const size: 1 | 2 | 4 = szBits === 0 ? 1 : szBits === 1 ? 2 : 4;
      const readImm = (cb: (c: Cpu68000, imm: number) => void) => {
        if (size === 4) fetchLong(cpu, cb);
        else fetchWord(cpu, (c, w) => cb(c, size === 1 ? w & 0xff : w & 0xffff));
      };
      readImm((c, imm) => {
        resolveEA(c, srcMode, srcReg, size, (cc, ea) => {
          readEA(cc, ea, size, (ccc, v) => {
            if (sub === 0xc) {
              ccc.lastInstr = `CMPI #$${hex(imm, 2)}`;
              doAddSub(ccc, v, imm, size, true);
              scheduleFetch(ccc);
              return;
            }
            let res = v;
            if (sub === 0x0) {
              res = v | imm;
              setNZ(ccc, res, size);
              ccc.lastInstr = 'ORI';
            } else if (sub === 0x2) {
              res = v & imm;
              setNZ(ccc, res, size);
              ccc.lastInstr = 'ANDI';
            } else if (sub === 0xa) {
              res = v ^ imm;
              setNZ(ccc, res, size);
              ccc.lastInstr = 'EORI';
            } else if (sub === 0x4) {
              res = doAddSub(ccc, v, imm, size, true);
              ccc.lastInstr = 'SUBI';
            } else {
              res = doAddSub(ccc, v, imm, size, false);
              ccc.lastInstr = 'ADDI';
            }
            writeEA(ccc, ea, size, res, (cccc) => scheduleFetch(cccc));
          });
        });
      });
      return;
    }
  }

  // ADD (D), SUB (9), CMP (B), AND (C), OR (8)
  if (top4 === 0xd || top4 === 0x9 || top4 === 0xb || top4 === 0xc || top4 === 0x8) {
    const reg = (op >> 9) & 7;
    const opmode = (op >> 6) & 7;
    const szBits = opmode & 3;
    const size: 1 | 2 | 4 = szBits === 0 ? 1 : szBits === 1 ? 2 : 4;
    const toMem = (opmode & 4) !== 0;

    if ((top4 === 0xd || top4 === 0x9) && (opmode === 3 || opmode === 7)) {
      // ADDA / SUBA
      const aSize: 2 | 4 = opmode === 3 ? 2 : 4;
      resolveEA(cpu, srcMode, srcReg, aSize, (c, ea) => {
        readEA(c, ea, aSize, (cc, v) => {
          const delta = signExtend(v, aSize);
          cc.a[reg] = (top4 === 0x9 ? cc.a[reg] - delta : cc.a[reg] + delta) >>> 0;
          cc.lastInstr = top4 === 0x9 ? `SUBA A${reg}` : `ADDA A${reg}`;
          scheduleFetch(cc);
        });
      });
      return;
    }

    resolveEA(cpu, srcMode, srcReg, size, (c, ea) => {
      readEA(c, ea, size, (cc, eaVal) => {
        const dVal = maskSize(cc.d[reg], size);
        if (top4 === 0xb) {
          cc.lastInstr = `CMP D${reg}`;
          doAddSub(cc, dVal, eaVal, size, true);
          scheduleFetch(cc);
          return;
        }
        const a = toMem ? eaVal : dVal;
        const b = toMem ? dVal : eaVal;
        let res = 0;
        if (top4 === 0xd) {
          res = doAddSub(cc, a, b, size, false);
          cc.lastInstr = `ADD D${reg}`;
        } else if (top4 === 0x9) {
          res = doAddSub(cc, a, b, size, true);
          cc.lastInstr = `SUB D${reg}`;
        } else if (top4 === 0xc) {
          res = a & b;
          setNZ(cc, res, size);
          cc.lastInstr = `AND D${reg}`;
        } else {
          res = a | b;
          setNZ(cc, res, size);
          cc.lastInstr = `OR D${reg}`;
        }
        if (toMem) {
          writeEA(cc, ea, size, res, (ccc) => scheduleFetch(ccc));
        } else {
          writeDn(cc, reg, res, size);
          scheduleFetch(cc);
        }
      });
    });
    return;
  }

  // Shifts / Rotates on Dn (0xE)
  if (top4 === 0xe) {
    const szBits = (op >> 6) & 3;
    if (szBits !== 3) {
      const size: 1 | 2 | 4 = szBits === 0 ? 1 : szBits === 1 ? 2 : 4;
      const dn = op & 7;
      const isLeft = Boolean((op >> 8) & 1);
      const isRegCnt = Boolean((op >> 5) & 1);
      const cntRaw = (op >> 9) & 7;
      const cnt = isRegCnt ? cpu.d[cntRaw] & 63 : cntRaw || 8;
      const kind = (op >> 3) & 3; // 0=AS, 1=LS, 2=ROX, 3=RO
      const bits = size * 8;
      let val = maskSize(cpu.d[dn], size);
      let lastCarry = 0;
      for (let i = 0; i < cnt; i++) {
        if (isLeft) {
          lastCarry = (val >>> (bits - 1)) & 1;
          val = maskSize((val << 1) | (kind === 3 ? lastCarry : 0), size);
        } else {
          lastCarry = val & 1;
          const topBit = kind === 0 ? (val & (1 << (bits - 1))) : kind === 3 ? (lastCarry << (bits - 1)) : 0;
          val = maskSize((val >>> 1) | topBit, size);
        }
      }
      writeDn(cpu, dn, val, size);
      setNZ(cpu, val, size);
      if (cnt > 0 && lastCarry) cpu.sr |= SR_C | SR_X;
      cpu.lastInstr = `${isLeft ? 'LSL' : 'LSR'} #${cnt},D${dn}`;
      scheduleFetch(cpu);
      return;
    }
  }

  cpu.lastInstr = `OP $${hex(op, 4)}`;
  scheduleFetch(cpu);
}

function reset68000(cpu: Cpu68000): void {
  cpu.d.fill(0);
  cpu.a.fill(0);
  cpu.pc = 0;
  cpu.sr = 0x2700;
  cpu.halted = false;
  cpu.queue = [];
  cpu.activeBus = null;
  cpu.lastInstr = 'RESET (Vectors $000000)';

  // Read 32-bit initial SSP from $000000 and 32-bit initial PC from $000004
  pushReadMem(cpu, 0x000000, 4, (c, ssp) => {
    c.a[7] = ssp >>> 0;
  });
  pushReadMem(cpu, 0x000004, 4, (c, initPc) => {
    c.pc = initPc & 0xffffff;
    c.lastInstr = `RESET -> $${hex(c.pc, 6)}`;
    scheduleFetch(c);
  });
}

export function stepCpu68000(
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
  _config: Record<string, unknown>,
  ctx: RetroStepContext,
): Record<string, LogicLevel> {
  let cpu = state._cpu68000 as Cpu68000 | undefined;
  if (!cpu) {
    cpu = {
      d: new Uint32Array(8),
      a: new Uint32Array(8),
      pc: 0,
      sr: 0x2700,
      cycles: 0,
      halted: false,
      lastInstr: 'RESET',
      prevClk: false,
      queue: [],
      activeBus: null,
      lastAddr: 0,
      lastData: 0,
    };
    reset68000(cpu);
    state._cpu68000 = cpu;
  }

  const out: Record<string, LogicLevel> = {};
  const clk = isHigh(inputs, 'CLK');
  const inReset = isActiveLow(inputs, '/RESET');
  const dtackReady = isActiveLowOrFloat(inputs, '/DTACK');

  if (inReset) {
    reset68000(cpu);
  } else if (!cpu.prevClk && clk) {
    if (!cpu.activeBus && cpu.queue.length === 0 && !cpu.halted) {
      scheduleFetch(cpu);
    }
    if (!cpu.activeBus) {
      cpu.activeBus = cpu.queue.shift() ?? null;
    }
    if (cpu.activeBus) {
      cpu.cycles++;
      cpu.lastAddr = cpu.activeBus.addr;
      if (cpu.activeBus.kind === 'write') {
        cpu.lastData = cpu.activeBus.data;
      }
    }
  } else if (cpu.prevClk && !clk) {
    if (cpu.activeBus && dtackReady) {
      const step = cpu.activeBus;
      cpu.activeBus = null;
      if (step.kind === 'read') {
        const w = readBus(inputs, 'D', 16);
        cpu.lastData = w;
        step.onDone(cpu, w);
      } else {
        step.onDone(cpu, step.data);
      }
    }
  }
  cpu.prevClk = clk;

  // Word address pins A1..A19 (A1 = bit 1 of byte address)
  writeBus(out, 'A', 19, cpu.lastAddr >>> 1, 1);
  if (clk && cpu.activeBus) {
    out['/AS'] = '0';
    out['/UDS'] = cpu.activeBus.uds ? '0' : '1';
    out['/LDS'] = cpu.activeBus.lds ? '0' : '1';
    out.RWB = cpu.activeBus.kind === 'read' ? '1' : '0';
    if (cpu.activeBus.kind === 'write') {
      writeBus(out, 'D', 16, cpu.activeBus.data);
    }
  } else {
    out['/AS'] = '1';
    out['/UDS'] = '1';
    out['/LDS'] = '1';
    out.RWB = '1';
  }

  const sr = cpu.sr;
  const flags =
    (sr & SR_S ? 'S' : 'u') +
    '-' +
    (sr & SR_X ? 'X' : 'x') +
    (sr & SR_N ? 'N' : 'n') +
    (sr & SR_Z ? 'Z' : 'z') +
    (sr & SR_V ? 'V' : 'v') +
    (sr & SR_C ? 'C' : 'c');

  const debug: CpuDebugState = {
    arch: 'MC68000',
    pc: `$${hex(cpu.pc, 6)}`,
    lastInstr: cpu.lastInstr,
    busOp: inReset
      ? 'RESET'
      : cpu.halted
        ? 'STOP'
        : cpu.activeBus
          ? cpu.activeBus.kind.toUpperCase()
          : 'IDLE',
    busAddr: `$${hex(cpu.lastAddr, 6)}`,
    busData: `$${hex(cpu.lastData, 4)}`,
    cycles: cpu.cycles,
    halted: cpu.halted,
    registers: [
      { name: 'D0', value: `$${hex(cpu.d[0], 8)}` },
      { name: 'D1', value: `$${hex(cpu.d[1], 8)}` },
      { name: 'D2', value: `$${hex(cpu.d[2], 8)}` },
      { name: 'A0', value: `$${hex(cpu.a[0], 8)}` },
      { name: 'A1', value: `$${hex(cpu.a[1], 8)}` },
      { name: 'SP', value: `$${hex(cpu.a[7], 8)}` },
    ],
    flags,
  };
  state._cpuDebug = debug;

  return out;
}
