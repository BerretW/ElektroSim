import { LogicLevel } from '../../types/circuit';
import {
  CpuDebugState,
  RetroStepContext,
  hex,
  isHigh,
  readBus,
  writeBus,
} from './busHelpers';

interface Am188BusStep {
  kind: 'read' | 'write' | 'ioread' | 'iowrite';
  addr: number; // 20-bit physical or 16-bit I/O port
  data: number;
  onDone: (cpu: CpuAm188, val: number) => void;
}

interface CpuAm188 {
  // General 16-bit registers: AX=0, CX=1, DX=2, BX=3, SP=4, BP=5, SI=6, DI=7
  regs: Uint16Array;
  // Segments: ES=0, CS=1, SS=2, DS=3
  segs: Uint16Array;
  ip: number;
  flags: number; // CF=0, PF=2, AF=4, ZF=6, SF=7, IF=9, DF=10, OF=11
  cycles: number;
  halted: boolean;
  lastInstr: string;
  prevClk: boolean;
  queue: Am188BusStep[];
  activeBus: Am188BusStep | null;
  lastAddr: number;
  lastData: number;
  lastIo: boolean;
}

const FL_CF = 0x0001;
const FL_PF = 0x0004;
const FL_ZF = 0x0040;
const FL_SF = 0x0080;
const FL_IF = 0x0200;
const FL_DF = 0x0400;
const FL_OF = 0x0800;

function physAddr(seg: number, off: number): number {
  return (((seg & 0xffff) << 4) + (off & 0xffff)) & 0xfffff;
}

function getR8(cpu: CpuAm188, idx: number): number {
  const r = idx & 3;
  return idx & 4 ? (cpu.regs[r] >> 8) & 0xff : cpu.regs[r] & 0xff;
}

function setR8(cpu: CpuAm188, idx: number, val: number): void {
  const r = idx & 3;
  const b = val & 0xff;
  if (idx & 4) cpu.regs[r] = (cpu.regs[r] & 0x00ff) | (b << 8);
  else cpu.regs[r] = (cpu.regs[r] & 0xff00) | b;
}

function parity8(v: number): boolean {
  let x = v & 0xff;
  x ^= x >> 4;
  x ^= x >> 2;
  x ^= x >> 1;
  return (x & 1) === 0;
}

function setLogicFlags(cpu: CpuAm188, val: number, is16: boolean): void {
  const m = is16 ? val & 0xffff : val & 0xff;
  const s = is16 ? 0x8000 : 0x80;
  cpu.flags &= ~(FL_CF | FL_OF | FL_SF | FL_ZF | FL_PF);
  if (m === 0) cpu.flags |= FL_ZF;
  if (m & s) cpu.flags |= FL_SF;
  if (parity8(m)) cpu.flags |= FL_PF;
}

function doAlu(cpu: CpuAm188, op: number, a: number, b: number, is16: boolean): number {
  const mask = is16 ? 0xffff : 0xff;
  const sign = is16 ? 0x8000 : 0x80;
  const av = a & mask;
  const bv = b & mask;
  let res = av;
  let cf = false;
  let of = false;

  switch (op & 7) {
    case 0: // ADD
    case 2: {
      // ADC
      const c = op === 2 && cpu.flags & FL_CF ? 1 : 0;
      const sum = av + bv + c;
      res = sum & mask;
      cf = sum > mask;
      of = (~(av ^ bv) & (av ^ res) & sign) !== 0;
      break;
    }
    case 1: // OR
      res = av | bv;
      break;
    case 4: // AND
      res = av & bv;
      break;
    case 6: // XOR
      res = av ^ bv;
      break;
    case 5: // SUB
    case 3: // SBB
    case 7: {
      // CMP
      const c = op === 3 && cpu.flags & FL_CF ? 1 : 0;
      const diff = av - bv - c;
      res = diff & mask;
      cf = diff < 0;
      of = ((av ^ bv) & (av ^ res) & sign) !== 0;
      break;
    }
  }
  setLogicFlags(cpu, res, is16);
  if (cf) cpu.flags |= FL_CF;
  if (of) cpu.flags |= FL_OF;
  return res;
}

function pushRead(cpu: CpuAm188, addr: number, onDone: (c: CpuAm188, v: number) => void): void {
  cpu.queue.push({ kind: 'read', addr: addr & 0xfffff, data: 0, onDone });
}

function pushWrite(cpu: CpuAm188, addr: number, data: number, onDone?: (c: CpuAm188) => void): void {
  cpu.queue.push({
    kind: 'write',
    addr: addr & 0xfffff,
    data: data & 0xff,
    onDone: (c) => {
      if (onDone) onDone(c);
    },
  });
}

function pushIoRead(cpu: CpuAm188, port: number, onDone: (c: CpuAm188, v: number) => void): void {
  cpu.queue.push({ kind: 'ioread', addr: port & 0xffff, data: 0, onDone });
}

function pushIoWrite(cpu: CpuAm188, port: number, data: number, onDone?: (c: CpuAm188) => void): void {
  cpu.queue.push({
    kind: 'iowrite',
    addr: port & 0xffff,
    data: data & 0xff,
    onDone: (c) => {
      if (onDone) onDone(c);
    },
  });
}

function fetchByte(cpu: CpuAm188, onDone: (c: CpuAm188, v: number) => void): void {
  const pa = physAddr(cpu.segs[1], cpu.ip);
  cpu.ip = (cpu.ip + 1) & 0xffff;
  pushRead(cpu, pa, onDone);
}

function fetchWord(cpu: CpuAm188, onDone: (c: CpuAm188, w: number) => void): void {
  let lo = 0;
  fetchByte(cpu, (_c, v) => {
    lo = v;
  });
  fetchByte(cpu, (c, hi) => {
    onDone(c, ((hi << 8) | lo) & 0xffff);
  });
}

function push16(cpu: CpuAm188, val: number, onDone?: (c: CpuAm188) => void): void {
  cpu.regs[4] = (cpu.regs[4] - 2) & 0xffff;
  const pa = physAddr(cpu.segs[2], cpu.regs[4]);
  pushWrite(cpu, pa, val & 0xff);
  pushWrite(cpu, (pa + 1) & 0xfffff, (val >> 8) & 0xff, onDone);
}

function pop16(cpu: CpuAm188, onDone: (c: CpuAm188, w: number) => void): void {
  const pa = physAddr(cpu.segs[2], cpu.regs[4]);
  cpu.regs[4] = (cpu.regs[4] + 2) & 0xffff;
  let lo = 0;
  pushRead(cpu, pa, (_c, v) => {
    lo = v;
  });
  pushRead(cpu, (pa + 1) & 0xfffff, (c, hi) => {
    onDone(c, ((hi << 8) | lo) & 0xffff);
  });
}

interface ModRmLoc {
  isReg: boolean;
  regIdx: number;
  phys: number;
}

function decodeModRm(
  cpu: CpuAm188,
  modrm: number,
  onDone: (c: CpuAm188, reg: number, loc: ModRmLoc) => void,
): void {
  const mod = (modrm >> 6) & 3;
  const reg = (modrm >> 3) & 7;
  const rm = modrm & 7;
  if (mod === 3) {
    onDone(cpu, reg, { isReg: true, regIdx: rm, phys: 0 });
    return;
  }
  if (mod === 0 && rm === 6) {
    fetchWord(cpu, (c, disp16) => {
      onDone(c, reg, { isReg: false, regIdx: 0, phys: physAddr(c.segs[3], disp16) });
    });
    return;
  }
  let base = 0;
  let useSs = false;
  switch (rm) {
    case 0:
      base = cpu.regs[3] + cpu.regs[6];
      break;
    case 1:
      base = cpu.regs[3] + cpu.regs[7];
      break;
    case 2:
      base = cpu.regs[5] + cpu.regs[6];
      useSs = true;
      break;
    case 3:
      base = cpu.regs[5] + cpu.regs[7];
      useSs = true;
      break;
    case 4:
      base = cpu.regs[6];
      break;
    case 5:
      base = cpu.regs[7];
      break;
    case 6:
      base = cpu.regs[5];
      useSs = true;
      break;
    case 7:
      base = cpu.regs[3];
      break;
  }
  const segVal = useSs ? cpu.segs[2] : cpu.segs[3];
  if (mod === 0) {
    onDone(cpu, reg, { isReg: false, regIdx: 0, phys: physAddr(segVal, base) });
  } else if (mod === 1) {
    fetchByte(cpu, (c, d8) => {
      const disp = d8 < 128 ? d8 : d8 - 256;
      onDone(c, reg, { isReg: false, regIdx: 0, phys: physAddr(segVal, base + disp) });
    });
  } else {
    fetchWord(cpu, (c, d16) => {
      onDone(c, reg, { isReg: false, regIdx: 0, phys: physAddr(segVal, base + d16) });
    });
  }
}

function readLoc(cpu: CpuAm188, loc: ModRmLoc, is16: boolean, onDone: (c: CpuAm188, v: number) => void): void {
  if (loc.isReg) {
    onDone(cpu, is16 ? cpu.regs[loc.regIdx] : getR8(cpu, loc.regIdx));
  } else if (!is16) {
    pushRead(cpu, loc.phys, onDone);
  } else {
    let lo = 0;
    pushRead(cpu, loc.phys, (_c, v) => {
      lo = v;
    });
    pushRead(cpu, (loc.phys + 1) & 0xfffff, (c, hi) => onDone(c, ((hi << 8) | lo) & 0xffff));
  }
}

function writeLoc(cpu: CpuAm188, loc: ModRmLoc, is16: boolean, val: number, onDone: (c: CpuAm188) => void): void {
  if (loc.isReg) {
    if (is16) cpu.regs[loc.regIdx] = val & 0xffff;
    else setR8(cpu, loc.regIdx, val);
    onDone(cpu);
  } else if (!is16) {
    pushWrite(cpu, loc.phys, val, onDone);
  } else {
    pushWrite(cpu, loc.phys, val & 0xff);
    pushWrite(cpu, (loc.phys + 1) & 0xfffff, (val >> 8) & 0xff, onDone);
  }
}

function testJcc(cpu: CpuAm188, cond: number): boolean {
  const cf = Boolean(cpu.flags & FL_CF);
  const zf = Boolean(cpu.flags & FL_ZF);
  const sf = Boolean(cpu.flags & FL_SF);
  const of = Boolean(cpu.flags & FL_OF);
  const pf = Boolean(cpu.flags & FL_PF);
  switch (cond & 0xf) {
    case 0x0: return of;
    case 0x1: return !of;
    case 0x2: return cf;
    case 0x3: return !cf;
    case 0x4: return zf;
    case 0x5: return !zf;
    case 0x6: return cf || zf;
    case 0x7: return !cf && !zf;
    case 0x8: return sf;
    case 0x9: return !sf;
    case 0xa: return pf;
    case 0xb: return !pf;
    case 0xc: return sf !== of;
    case 0xd: return sf === of;
    case 0xe: return zf || sf !== of;
    default: return !zf && sf === of;
  }
}

function scheduleFetch(cpu: CpuAm188): void {
  if (cpu.halted) return;
  fetchByte(cpu, (c, op) => decodeOp(c, op));
}

const REG16_NAMES = ['AX', 'CX', 'DX', 'BX', 'SP', 'BP', 'SI', 'DI'];
const REG8_NAMES = ['AL', 'CL', 'DL', 'BL', 'AH', 'CH', 'DH', 'BH'];

function decodeOp(cpu: CpuAm188, op: number): void {
  // MOV r8, imm8 (B0..B7)
  if (op >= 0xb0 && op <= 0xb7) {
    const r = op & 7;
    fetchByte(cpu, (c, imm) => {
      setR8(c, r, imm);
      c.lastInstr = `MOV ${REG8_NAMES[r]},${hex(imm, 2)}h`;
      scheduleFetch(c);
    });
    return;
  }
  // MOV r16, imm16 (B8..BF)
  if (op >= 0xb8 && op <= 0xbf) {
    const r = op & 7;
    fetchWord(cpu, (c, imm) => {
      c.regs[r] = imm;
      c.lastInstr = `MOV ${REG16_NAMES[r]},${hex(imm, 4)}h`;
      scheduleFetch(c);
    });
    return;
  }
  // INC r16 (40..47) / DEC r16 (48..4F)
  if (op >= 0x40 && op <= 0x4f) {
    const r = op & 7;
    const isDec = op >= 0x48;
    const prevCf = cpu.flags & FL_CF;
    cpu.regs[r] = doAlu(cpu, isDec ? 5 : 0, cpu.regs[r], 1, true);
    cpu.flags = (cpu.flags & ~FL_CF) | prevCf;
    cpu.lastInstr = `${isDec ? 'DEC' : 'INC'} ${REG16_NAMES[r]}`;
    scheduleFetch(cpu);
    return;
  }
  // PUSH r16 (50..57) / POP r16 (58..5F)
  if (op >= 0x50 && op <= 0x57) {
    const r = op & 7;
    cpu.lastInstr = `PUSH ${REG16_NAMES[r]}`;
    push16(cpu, cpu.regs[r], (c) => scheduleFetch(c));
    return;
  }
  if (op >= 0x58 && op <= 0x5f) {
    const r = op & 7;
    cpu.lastInstr = `POP ${REG16_NAMES[r]}`;
    pop16(cpu, (c, w) => {
      c.regs[r] = w;
      scheduleFetch(c);
    });
    return;
  }
  // Jcc rel8 (70..7F)
  if (op >= 0x70 && op <= 0x7f) {
    const cond = op & 0xf;
    fetchByte(cpu, (c, raw) => {
      const off = raw < 128 ? raw : raw - 256;
      const tgt = (c.ip + off) & 0xffff;
      c.lastInstr = `Jcc ${hex(tgt, 4)}h`;
      if (testJcc(c, cond)) c.ip = tgt;
      scheduleFetch(c);
    });
    return;
  }
  // ALU r/m, r or r, r/m or AL/AX, imm (00..3D)
  if (op < 0x40 && (op & 7) < 6) {
    const alu = (op >> 3) & 7;
    const mode = op & 7;
    const is16 = (mode & 1) === 1;
    const mn = ['ADD', 'OR', 'ADC', 'SBB', 'AND', 'SUB', 'XOR', 'CMP'][alu];
    if (mode === 4 || mode === 5) {
      const cb = (c: CpuAm188, imm: number) => {
        const res = doAlu(c, alu, is16 ? c.regs[0] : getR8(c, 0), imm, is16);
        if (alu !== 7) {
          if (is16) c.regs[0] = res;
          else setR8(c, 0, res);
        }
        c.lastInstr = `${mn} ${is16 ? 'AX' : 'AL'},${hex(imm, is16 ? 4 : 2)}h`;
        scheduleFetch(c);
      };
      if (is16) fetchWord(cpu, cb);
      else fetchByte(cpu, cb);
      return;
    }
    const dirToReg = (mode & 2) !== 0;
    fetchByte(cpu, (c, modrm) => {
      decodeModRm(c, modrm, (cc, reg, loc) => {
        readLoc(cc, loc, is16, (ccc, rmVal) => {
          const rVal = is16 ? ccc.regs[reg] : getR8(ccc, reg);
          const a = dirToReg ? rVal : rmVal;
          const b = dirToReg ? rmVal : rVal;
          const res = doAlu(ccc, alu, a, b, is16);
          ccc.lastInstr = mn;
          if (alu === 7) {
            scheduleFetch(ccc);
          } else if (dirToReg) {
            if (is16) ccc.regs[reg] = res;
            else setR8(ccc, reg, res);
            scheduleFetch(ccc);
          } else {
            writeLoc(ccc, loc, is16, res, (cccc) => scheduleFetch(cccc));
          }
        });
      });
    });
    return;
  }

  // Group 1 ALU r/m, imm (80, 81, 83)
  if (op === 0x80 || op === 0x81 || op === 0x83) {
    const is16 = op !== 0x80;
    fetchByte(cpu, (c, modrm) => {
      decodeModRm(c, modrm, (cc, alu, loc) => {
        const readImm = (cb: (ccc: CpuAm188, imm: number) => void) => {
          if (op === 0x81) fetchWord(cc, cb);
          else
            fetchByte(cc, (ccc, b) =>
              cb(ccc, op === 0x83 ? ((b < 128 ? b : b - 256) & 0xffff) : b),
            );
        };
        readImm((ccc, imm) => {
          readLoc(ccc, loc, is16, (cccc, v) => {
            const res = doAlu(cccc, alu, v, imm, is16);
            cccc.lastInstr = ['ADD', 'OR', 'ADC', 'SBB', 'AND', 'SUB', 'XOR', 'CMP'][alu];
            if (alu === 7) scheduleFetch(cccc);
            else writeLoc(cccc, loc, is16, res, (c5) => scheduleFetch(c5));
          });
        });
      });
    });
    return;
  }

  // MOV r/m, r and r, r/m (88..8B), MOV sreg (8C, 8E)
  if (op >= 0x88 && op <= 0x8b) {
    const is16 = (op & 1) === 1;
    const toReg = (op & 2) !== 0;
    fetchByte(cpu, (c, modrm) => {
      decodeModRm(c, modrm, (cc, reg, loc) => {
        cc.lastInstr = 'MOV';
        if (toReg) {
          readLoc(cc, loc, is16, (ccc, v) => {
            if (is16) ccc.regs[reg] = v;
            else setR8(ccc, reg, v);
            scheduleFetch(ccc);
          });
        } else {
          const v = is16 ? cc.regs[reg] : getR8(cc, reg);
          writeLoc(cc, loc, is16, v, (ccc) => scheduleFetch(ccc));
        }
      });
    });
    return;
  }
  if (op === 0x8e || op === 0x8c) {
    const toSeg = op === 0x8e;
    fetchByte(cpu, (c, modrm) => {
      decodeModRm(c, modrm, (cc, sreg, loc) => {
        cc.lastInstr = 'MOV SREG';
        if (toSeg) {
          readLoc(cc, loc, true, (ccc, v) => {
            ccc.segs[sreg & 3] = v;
            scheduleFetch(ccc);
          });
        } else {
          writeLoc(cc, loc, true, cc.segs[sreg & 3], (ccc) => scheduleFetch(ccc));
        }
      });
    });
    return;
  }

  // INC/DEC r/m8 (FE)
  if (op === 0xfe) {
    fetchByte(cpu, (c, modrm) => {
      decodeModRm(c, modrm, (cc, sub, loc) => {
        readLoc(cc, loc, false, (ccc, v) => {
          const prevCf = ccc.flags & FL_CF;
          const res = doAlu(ccc, sub === 1 ? 5 : 0, v, 1, false);
          ccc.flags = (ccc.flags & ~FL_CF) | prevCf;
          ccc.lastInstr = sub === 1 ? 'DEC r/m8' : 'INC r/m8';
          writeLoc(ccc, loc, false, res, (cccc) => scheduleFetch(cccc));
        });
      });
    });
    return;
  }

  switch (op) {
    case 0x90:
      cpu.lastInstr = 'NOP';
      break;
    case 0xf4:
      cpu.halted = true;
      cpu.lastInstr = 'HLT';
      return;
    case 0xfa:
      cpu.flags &= ~FL_IF;
      cpu.lastInstr = 'CLI';
      break;
    case 0xfb:
      cpu.flags |= FL_IF;
      cpu.lastInstr = 'STI';
      break;
    case 0xfc:
      cpu.flags &= ~FL_DF;
      cpu.lastInstr = 'CLD';
      break;
    case 0xfd:
      cpu.flags |= FL_DF;
      cpu.lastInstr = 'STD';
      break;
    case 0xf8:
      cpu.flags &= ~FL_CF;
      cpu.lastInstr = 'CLC';
      break;
    case 0xf9:
      cpu.flags |= FL_CF;
      cpu.lastInstr = 'STC';
      break;
    case 0xac: {
      // LODSB
      const pa = physAddr(cpu.segs[3], cpu.regs[6]);
      cpu.regs[6] = (cpu.regs[6] + (cpu.flags & FL_DF ? -1 : 1)) & 0xffff;
      cpu.lastInstr = 'LODSB';
      pushRead(cpu, pa, (c, v) => {
        setR8(c, 0, v);
        scheduleFetch(c);
      });
      return;
    }
    case 0xaa: {
      // STOSB
      const pa = physAddr(cpu.segs[0], cpu.regs[7]);
      cpu.regs[7] = (cpu.regs[7] + (cpu.flags & FL_DF ? -1 : 1)) & 0xffff;
      cpu.lastInstr = 'STOSB';
      pushWrite(cpu, pa, getR8(cpu, 0), (c) => scheduleFetch(c));
      return;
    }
    case 0xe4: // IN AL, imm8
      fetchByte(cpu, (c, port) => {
        c.lastInstr = `IN AL,${hex(port, 2)}h`;
        pushIoRead(c, port, (cc, v) => {
          setR8(cc, 0, v);
          scheduleFetch(cc);
        });
      });
      return;
    case 0xec: // IN AL, DX
      cpu.lastInstr = `IN AL,DX`;
      pushIoRead(cpu, cpu.regs[2], (c, v) => {
        setR8(c, 0, v);
        scheduleFetch(c);
      });
      return;
    case 0xe6: // OUT imm8, AL
      fetchByte(cpu, (c, port) => {
        c.lastInstr = `OUT ${hex(port, 2)}h,AL`;
        pushIoWrite(c, port, getR8(c, 0), (cc) => scheduleFetch(cc));
      });
      return;
    case 0xee: // OUT DX, AL
      cpu.lastInstr = `OUT DX,AL`;
      pushIoWrite(cpu, cpu.regs[2], getR8(cpu, 0), (c) => scheduleFetch(c));
      return;
    case 0xe2: // LOOP rel8
      fetchByte(cpu, (c, raw) => {
        c.regs[1] = (c.regs[1] - 1) & 0xffff;
        const off = raw < 128 ? raw : raw - 256;
        const tgt = (c.ip + off) & 0xffff;
        c.lastInstr = `LOOP ${hex(tgt, 4)}h`;
        if (c.regs[1] !== 0) c.ip = tgt;
        scheduleFetch(c);
      });
      return;
    case 0xeb: // JMP short rel8
      fetchByte(cpu, (c, raw) => {
        const off = raw < 128 ? raw : raw - 256;
        c.ip = (c.ip + off) & 0xffff;
        c.lastInstr = `JMP ${hex(c.ip, 4)}h`;
        scheduleFetch(c);
      });
      return;
    case 0xe9: // JMP near rel16
      fetchWord(cpu, (c, rel) => {
        c.ip = (c.ip + rel) & 0xffff;
        c.lastInstr = `JMP ${hex(c.ip, 4)}h`;
        scheduleFetch(c);
      });
      return;
    case 0xea: {
      // JMP far ptr16:16
      let off = 0;
      fetchWord(cpu, (_c, w) => {
        off = w;
      });
      fetchWord(cpu, (c, seg) => {
        c.segs[1] = seg;
        c.ip = off;
        c.lastInstr = `JMP ${hex(seg, 4)}:${hex(off, 4)}`;
        scheduleFetch(c);
      });
      return;
    }
    case 0xe8: // CALL near rel16
      fetchWord(cpu, (c, rel) => {
        const tgt = (c.ip + rel) & 0xffff;
        c.lastInstr = `CALL ${hex(tgt, 4)}h`;
        push16(c, c.ip, (cc) => {
          cc.ip = tgt;
          scheduleFetch(cc);
        });
      });
      return;
    case 0xc3: // RET
      cpu.lastInstr = 'RET';
      pop16(cpu, (c, w) => {
        c.ip = w;
        scheduleFetch(c);
      });
      return;
    case 0xa0: // MOV AL, [moffs16]
      fetchWord(cpu, (c, off) => {
        c.lastInstr = `MOV AL,[${hex(off, 4)}h]`;
        pushRead(c, physAddr(c.segs[3], off), (cc, v) => {
          setR8(cc, 0, v);
          scheduleFetch(cc);
        });
      });
      return;
    case 0xa2: // MOV [moffs16], AL
      fetchWord(cpu, (c, off) => {
        c.lastInstr = `MOV [${hex(off, 4)}h],AL`;
        pushWrite(c, physAddr(c.segs[3], off), getR8(c, 0), (cc) => scheduleFetch(cc));
      });
      return;
    default:
      cpu.lastInstr = `OP ${hex(op, 2)}h`;
      break;
  }
  scheduleFetch(cpu);
}

function resetAm188(cpu: CpuAm188): void {
  cpu.regs.fill(0);
  cpu.regs[4] = 0x7ffe; // SP
  cpu.segs[0] = 0x0000; // ES
  cpu.segs[1] = 0xf000; // CS (F000:FFF0 -> physical 0xFFFF0)
  cpu.segs[2] = 0x0000; // SS
  cpu.segs[3] = 0xf000; // DS
  cpu.ip = 0xfff0;
  cpu.flags = 0x0002;
  cpu.halted = false;
  cpu.queue = [];
  cpu.activeBus = null;
  cpu.lastInstr = 'RESET (F000:FFF0)';
  scheduleFetch(cpu);
}

export function stepCpuAm188(
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
  _config: Record<string, unknown>,
  ctx: RetroStepContext,
): Record<string, LogicLevel> {
  let cpu = state._cpuAm188 as CpuAm188 | undefined;
  if (!cpu) {
    cpu = {
      regs: new Uint16Array(8),
      segs: new Uint16Array(4),
      ip: 0xfff0,
      flags: 0x0002,
      cycles: 0,
      halted: false,
      lastInstr: 'RESET',
      prevClk: false,
      queue: [],
      activeBus: null,
      lastAddr: 0xffff0,
      lastData: 0,
      lastIo: false,
    };
    resetAm188(cpu);
    state._cpuAm188 = cpu;
  }

  const out: Record<string, LogicLevel> = {};
  const clk = isHigh(inputs, 'CLK');
  const inReset = isHigh(inputs, 'RES'); // 80188/Am188 RES is active-HIGH

  if (inReset) {
    resetAm188(cpu);
  } else if (!cpu.prevClk && clk) {
    if (!cpu.activeBus && cpu.queue.length === 0 && !cpu.halted) {
      scheduleFetch(cpu);
    }
    cpu.activeBus = cpu.queue.shift() ?? null;
    if (cpu.activeBus) {
      cpu.cycles++;
      cpu.lastAddr = cpu.activeBus.addr;
      cpu.lastIo = cpu.activeBus.kind === 'ioread' || cpu.activeBus.kind === 'iowrite';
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

  writeBus(out, 'A', 20, cpu.lastAddr);
  if (clk && cpu.activeBus) {
    const isIo = cpu.activeBus.kind === 'ioread' || cpu.activeBus.kind === 'iowrite';
    const isRd = cpu.activeBus.kind === 'read' || cpu.activeBus.kind === 'ioread';
    out.IO_M = isIo ? '1' : '0';
    out['/RD'] = isRd ? '0' : '1';
    out['/WR'] = isRd ? '1' : '0';
    // Built-in Am188 programmable chip selects (default memory/IO map):
    // /UCS: upper 32KB ROM ($F8000..$FFFFF)
    // /LCS: lower 32KB RAM ($00000..$07FFF)
    // /PCS0: I/O ports $0000..$007F
    out['/UCS'] = !isIo && cpu.lastAddr >= 0xf8000 ? '0' : '1';
    out['/LCS'] = !isIo && cpu.lastAddr < 0x08000 ? '0' : '1';
    out['/PCS0'] = isIo && (cpu.lastAddr & 0xff80) === 0 ? '0' : '1';
    if (!isRd) {
      writeBus(out, 'D', 8, cpu.activeBus.data);
    }
  } else {
    out.IO_M = '0';
    out['/RD'] = '1';
    out['/WR'] = '1';
    out['/UCS'] = '1';
    out['/LCS'] = '1';
    out['/PCS0'] = '1';
  }

  const fl = cpu.flags;
  const flags =
    (fl & FL_OF ? 'O' : 'o') +
    (fl & FL_DF ? 'D' : 'd') +
    (fl & FL_IF ? 'I' : 'i') +
    (fl & FL_SF ? 'S' : 's') +
    (fl & FL_ZF ? 'Z' : 'z') +
    (fl & FL_PF ? 'P' : 'p') +
    (fl & FL_CF ? 'C' : 'c');

  const debug: CpuDebugState = {
    arch: 'AM188',
    pc: `${hex(cpu.segs[1], 4)}:${hex(cpu.ip, 4)}`,
    lastInstr: cpu.lastInstr,
    busOp: inReset
      ? 'RESET'
      : cpu.halted
        ? 'HLT'
        : cpu.activeBus
          ? cpu.activeBus.kind.toUpperCase()
          : 'IDLE',
    busAddr: `$${hex(cpu.lastAddr, 5)}`,
    busData: `$${hex(cpu.lastData, 2)}`,
    cycles: cpu.cycles,
    halted: cpu.halted,
    registers: [
      { name: 'AX', value: `$${hex(cpu.regs[0], 4)}` },
      { name: 'BX', value: `$${hex(cpu.regs[3], 4)}` },
      { name: 'CX', value: `$${hex(cpu.regs[1], 4)}` },
      { name: 'DX', value: `$${hex(cpu.regs[2], 4)}` },
      { name: 'SI', value: `$${hex(cpu.regs[6], 4)}` },
      { name: 'SP', value: `$${hex(cpu.regs[4], 4)}` },
      { name: 'DS', value: `$${hex(cpu.segs[3], 4)}` },
    ],
    flags,
  };
  state._cpuDebug = debug;

  return out;
}
