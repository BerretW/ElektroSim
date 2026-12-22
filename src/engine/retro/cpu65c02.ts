import { LogicLevel } from '../../types/circuit';
import {
  CpuDebugState,
  RetroStepContext,
  hex,
  isActiveLow,
  isHigh,
  readBus,
  writeBus,
} from './busHelpers';

type AddrMode =
  | 'IMP'
  | 'ACC'
  | 'IMM'
  | 'ZP'
  | 'ZPX'
  | 'ZPY'
  | 'ABS'
  | 'ABSX'
  | 'ABSY'
  | 'IND'
  | 'INDX'
  | 'INDY'
  | 'INDZP'
  | 'ABSINDX'
  | 'REL';

interface OpInfo {
  mn: string;
  mode: AddrMode;
  writeOnly?: boolean;
  rmw?: boolean;
}

const OP_TABLE: Record<number, OpInfo> = {
  // LDA
  0xa9: { mn: 'LDA', mode: 'IMM' },
  0xa5: { mn: 'LDA', mode: 'ZP' },
  0xb5: { mn: 'LDA', mode: 'ZPX' },
  0xad: { mn: 'LDA', mode: 'ABS' },
  0xbd: { mn: 'LDA', mode: 'ABSX' },
  0xb9: { mn: 'LDA', mode: 'ABSY' },
  0xa1: { mn: 'LDA', mode: 'INDX' },
  0xb1: { mn: 'LDA', mode: 'INDY' },
  0xb2: { mn: 'LDA', mode: 'INDZP' },
  // LDX
  0xa2: { mn: 'LDX', mode: 'IMM' },
  0xa6: { mn: 'LDX', mode: 'ZP' },
  0xb6: { mn: 'LDX', mode: 'ZPY' },
  0xae: { mn: 'LDX', mode: 'ABS' },
  0xbe: { mn: 'LDX', mode: 'ABSY' },
  // LDY
  0xa0: { mn: 'LDY', mode: 'IMM' },
  0xa4: { mn: 'LDY', mode: 'ZP' },
  0xb4: { mn: 'LDY', mode: 'ZPX' },
  0xac: { mn: 'LDY', mode: 'ABS' },
  0xbc: { mn: 'LDY', mode: 'ABSX' },
  // STA
  0x85: { mn: 'STA', mode: 'ZP', writeOnly: true },
  0x95: { mn: 'STA', mode: 'ZPX', writeOnly: true },
  0x8d: { mn: 'STA', mode: 'ABS', writeOnly: true },
  0x9d: { mn: 'STA', mode: 'ABSX', writeOnly: true },
  0x99: { mn: 'STA', mode: 'ABSY', writeOnly: true },
  0x81: { mn: 'STA', mode: 'INDX', writeOnly: true },
  0x91: { mn: 'STA', mode: 'INDY', writeOnly: true },
  0x92: { mn: 'STA', mode: 'INDZP', writeOnly: true },
  // STX
  0x86: { mn: 'STX', mode: 'ZP', writeOnly: true },
  0x96: { mn: 'STX', mode: 'ZPY', writeOnly: true },
  0x8e: { mn: 'STX', mode: 'ABS', writeOnly: true },
  // STY
  0x84: { mn: 'STY', mode: 'ZP', writeOnly: true },
  0x94: { mn: 'STY', mode: 'ZPX', writeOnly: true },
  0x8c: { mn: 'STY', mode: 'ABS', writeOnly: true },
  // STZ (65C02)
  0x64: { mn: 'STZ', mode: 'ZP', writeOnly: true },
  0x74: { mn: 'STZ', mode: 'ZPX', writeOnly: true },
  0x9c: { mn: 'STZ', mode: 'ABS', writeOnly: true },
  0x9e: { mn: 'STZ', mode: 'ABSX', writeOnly: true },
  // Transfers
  0xaa: { mn: 'TAX', mode: 'IMP' },
  0x8a: { mn: 'TXA', mode: 'IMP' },
  0xa8: { mn: 'TAY', mode: 'IMP' },
  0x98: { mn: 'TYA', mode: 'IMP' },
  0xba: { mn: 'TSX', mode: 'IMP' },
  0x9a: { mn: 'TXS', mode: 'IMP' },
  // Stack
  0x48: { mn: 'PHA', mode: 'IMP' },
  0x68: { mn: 'PLA', mode: 'IMP' },
  0x08: { mn: 'PHP', mode: 'IMP' },
  0x28: { mn: 'PLP', mode: 'IMP' },
  0xda: { mn: 'PHX', mode: 'IMP' },
  0xfa: { mn: 'PLX', mode: 'IMP' },
  0x5a: { mn: 'PHY', mode: 'IMP' },
  0x7a: { mn: 'PLY', mode: 'IMP' },
  // Logic AND / ORA / EOR / BIT / TRB / TSB
  0x29: { mn: 'AND', mode: 'IMM' },
  0x25: { mn: 'AND', mode: 'ZP' },
  0x35: { mn: 'AND', mode: 'ZPX' },
  0x2d: { mn: 'AND', mode: 'ABS' },
  0x3d: { mn: 'AND', mode: 'ABSX' },
  0x39: { mn: 'AND', mode: 'ABSY' },
  0x21: { mn: 'AND', mode: 'INDX' },
  0x31: { mn: 'AND', mode: 'INDY' },
  0x32: { mn: 'AND', mode: 'INDZP' },
  0x09: { mn: 'ORA', mode: 'IMM' },
  0x05: { mn: 'ORA', mode: 'ZP' },
  0x15: { mn: 'ORA', mode: 'ZPX' },
  0x0d: { mn: 'ORA', mode: 'ABS' },
  0x1d: { mn: 'ORA', mode: 'ABSX' },
  0x19: { mn: 'ORA', mode: 'ABSY' },
  0x01: { mn: 'ORA', mode: 'INDX' },
  0x11: { mn: 'ORA', mode: 'INDY' },
  0x12: { mn: 'ORA', mode: 'INDZP' },
  0x49: { mn: 'EOR', mode: 'IMM' },
  0x45: { mn: 'EOR', mode: 'ZP' },
  0x55: { mn: 'EOR', mode: 'ZPX' },
  0x4d: { mn: 'EOR', mode: 'ABS' },
  0x5d: { mn: 'EOR', mode: 'ABSX' },
  0x59: { mn: 'EOR', mode: 'ABSY' },
  0x41: { mn: 'EOR', mode: 'INDX' },
  0x51: { mn: 'EOR', mode: 'INDY' },
  0x52: { mn: 'EOR', mode: 'INDZP' },
  0x89: { mn: 'BIT', mode: 'IMM' },
  0x24: { mn: 'BIT', mode: 'ZP' },
  0x34: { mn: 'BIT', mode: 'ZPX' },
  0x2c: { mn: 'BIT', mode: 'ABS' },
  0x3c: { mn: 'BIT', mode: 'ABSX' },
  0x14: { mn: 'TRB', mode: 'ZP', rmw: true },
  0x1c: { mn: 'TRB', mode: 'ABS', rmw: true },
  0x04: { mn: 'TSB', mode: 'ZP', rmw: true },
  0x0c: { mn: 'TSB', mode: 'ABS', rmw: true },
  // ADC / SBC
  0x69: { mn: 'ADC', mode: 'IMM' },
  0x65: { mn: 'ADC', mode: 'ZP' },
  0x75: { mn: 'ADC', mode: 'ZPX' },
  0x6d: { mn: 'ADC', mode: 'ABS' },
  0x7d: { mn: 'ADC', mode: 'ABSX' },
  0x79: { mn: 'ADC', mode: 'ABSY' },
  0x61: { mn: 'ADC', mode: 'INDX' },
  0x71: { mn: 'ADC', mode: 'INDY' },
  0x72: { mn: 'ADC', mode: 'INDZP' },
  0xe9: { mn: 'SBC', mode: 'IMM' },
  0xe5: { mn: 'SBC', mode: 'ZP' },
  0xf5: { mn: 'SBC', mode: 'ZPX' },
  0xed: { mn: 'SBC', mode: 'ABS' },
  0xfd: { mn: 'SBC', mode: 'ABSX' },
  0xf9: { mn: 'SBC', mode: 'ABSY' },
  0xe1: { mn: 'SBC', mode: 'INDX' },
  0xf1: { mn: 'SBC', mode: 'INDY' },
  0xf2: { mn: 'SBC', mode: 'INDZP' },
  // CMP / CPX / CPY
  0xc9: { mn: 'CMP', mode: 'IMM' },
  0xc5: { mn: 'CMP', mode: 'ZP' },
  0xd5: { mn: 'CMP', mode: 'ZPX' },
  0xcd: { mn: 'CMP', mode: 'ABS' },
  0xdd: { mn: 'CMP', mode: 'ABSX' },
  0xd9: { mn: 'CMP', mode: 'ABSY' },
  0xc1: { mn: 'CMP', mode: 'INDX' },
  0xd1: { mn: 'CMP', mode: 'INDY' },
  0xd2: { mn: 'CMP', mode: 'INDZP' },
  0xe0: { mn: 'CPX', mode: 'IMM' },
  0xe4: { mn: 'CPX', mode: 'ZP' },
  0xec: { mn: 'CPX', mode: 'ABS' },
  0xc0: { mn: 'CPY', mode: 'IMM' },
  0xc4: { mn: 'CPY', mode: 'ZP' },
  0xcc: { mn: 'CPY', mode: 'ABS' },
  // INC / DEC
  0x1a: { mn: 'INC', mode: 'ACC' },
  0xe6: { mn: 'INC', mode: 'ZP', rmw: true },
  0xf6: { mn: 'INC', mode: 'ZPX', rmw: true },
  0xee: { mn: 'INC', mode: 'ABS', rmw: true },
  0xfe: { mn: 'INC', mode: 'ABSX', rmw: true },
  0x3a: { mn: 'DEC', mode: 'ACC' },
  0xc6: { mn: 'DEC', mode: 'ZP', rmw: true },
  0xd6: { mn: 'DEC', mode: 'ZPX', rmw: true },
  0xce: { mn: 'DEC', mode: 'ABS', rmw: true },
  0xde: { mn: 'DEC', mode: 'ABSX', rmw: true },
  0xe8: { mn: 'INX', mode: 'IMP' },
  0xca: { mn: 'DEX', mode: 'IMP' },
  0xc8: { mn: 'INY', mode: 'IMP' },
  0x88: { mn: 'DEY', mode: 'IMP' },
  // Shifts & Rotates
  0x0a: { mn: 'ASL', mode: 'ACC' },
  0x06: { mn: 'ASL', mode: 'ZP', rmw: true },
  0x16: { mn: 'ASL', mode: 'ZPX', rmw: true },
  0x0e: { mn: 'ASL', mode: 'ABS', rmw: true },
  0x1e: { mn: 'ASL', mode: 'ABSX', rmw: true },
  0x4a: { mn: 'LSR', mode: 'ACC' },
  0x46: { mn: 'LSR', mode: 'ZP', rmw: true },
  0x56: { mn: 'LSR', mode: 'ZPX', rmw: true },
  0x4e: { mn: 'LSR', mode: 'ABS', rmw: true },
  0x5e: { mn: 'LSR', mode: 'ABSX', rmw: true },
  0x2a: { mn: 'ROL', mode: 'ACC' },
  0x26: { mn: 'ROL', mode: 'ZP', rmw: true },
  0x36: { mn: 'ROL', mode: 'ZPX', rmw: true },
  0x2e: { mn: 'ROL', mode: 'ABS', rmw: true },
  0x3e: { mn: 'ROL', mode: 'ABSX', rmw: true },
  0x6a: { mn: 'ROR', mode: 'ACC' },
  0x66: { mn: 'ROR', mode: 'ZP', rmw: true },
  0x76: { mn: 'ROR', mode: 'ZPX', rmw: true },
  0x6e: { mn: 'ROR', mode: 'ABS', rmw: true },
  0x7e: { mn: 'ROR', mode: 'ABSX', rmw: true },
  // Branches
  0x80: { mn: 'BRA', mode: 'REL' },
  0x10: { mn: 'BPL', mode: 'REL' },
  0x30: { mn: 'BMI', mode: 'REL' },
  0x50: { mn: 'BVC', mode: 'REL' },
  0x70: { mn: 'BVS', mode: 'REL' },
  0x90: { mn: 'BCC', mode: 'REL' },
  0xb0: { mn: 'BCS', mode: 'REL' },
  0xd0: { mn: 'BNE', mode: 'REL' },
  0xf0: { mn: 'BEQ', mode: 'REL' },
  // Jumps & Subroutines
  0x4c: { mn: 'JMP', mode: 'ABS' },
  0x6c: { mn: 'JMP', mode: 'IND' },
  0x7c: { mn: 'JMP', mode: 'ABSINDX' },
  0x20: { mn: 'JSR', mode: 'ABS' },
  0x60: { mn: 'RTS', mode: 'IMP' },
  0x40: { mn: 'RTI', mode: 'IMP' },
  0x00: { mn: 'BRK', mode: 'IMP' },
  // Flags & Misc
  0x18: { mn: 'CLC', mode: 'IMP' },
  0x38: { mn: 'SEC', mode: 'IMP' },
  0x58: { mn: 'CLI', mode: 'IMP' },
  0x78: { mn: 'SEI', mode: 'IMP' },
  0xb8: { mn: 'CLV', mode: 'IMP' },
  0xd8: { mn: 'CLD', mode: 'IMP' },
  0xf8: { mn: 'SED', mode: 'IMP' },
  0xea: { mn: 'NOP', mode: 'IMP' },
  0xcb: { mn: 'WAI', mode: 'IMP' },
  0xdb: { mn: 'STP', mode: 'IMP' },
};

interface BusStep {
  kind: 'read' | 'write';
  addr: number;
  data: number;
  sync: boolean;
  onDone: (cpu: Cpu65C02, val: number) => void;
}

interface Cpu65C02 {
  a: number;
  x: number;
  y: number;
  sp: number;
  pc: number;
  p: number; // NV1BDIZC
  cycles: number;
  halted: boolean;
  waiting: boolean;
  lastInstr: string;
  prevClk: boolean;
  prevNmi: boolean;
  nmiPending: boolean;
  queue: BusStep[];
  activeBus: BusStep | null;
  lastAddr: number;
  lastData: number;
  lastRwb: boolean;
}

const FLAG_C = 0x01;
const FLAG_Z = 0x02;
const FLAG_I = 0x04;
const FLAG_D = 0x08;
const FLAG_B = 0x10;
const FLAG_U = 0x20;
const FLAG_V = 0x40;
const FLAG_N = 0x80;

function setNZ(cpu: Cpu65C02, v: number): number {
  const b = v & 0xff;
  if (b === 0) cpu.p |= FLAG_Z;
  else cpu.p &= ~FLAG_Z;
  if (b & 0x80) cpu.p |= FLAG_N;
  else cpu.p &= ~FLAG_N;
  return b;
}

function doAdc(cpu: Cpu65C02, val: number): void {
  const c = cpu.p & FLAG_C ? 1 : 0;
  let sum = cpu.a + val + c;
  const vFlag = (~(cpu.a ^ val) & (cpu.a ^ sum) & 0x80) !== 0;
  if (vFlag) cpu.p |= FLAG_V;
  else cpu.p &= ~FLAG_V;

  if (cpu.p & FLAG_D) {
    let lo = (cpu.a & 0x0f) + (val & 0x0f) + c;
    if (lo > 9) lo += 6;
    let hi = (cpu.a >> 4) + (val >> 4) + (lo > 15 ? 1 : 0);
    if (hi > 9) hi += 6;
    if (hi > 15) cpu.p |= FLAG_C;
    else cpu.p &= ~FLAG_C;
    cpu.a = setNZ(cpu, ((hi & 0x0f) << 4) | (lo & 0x0f));
  } else {
    if (sum > 0xff) cpu.p |= FLAG_C;
    else cpu.p &= ~FLAG_C;
    cpu.a = setNZ(cpu, sum & 0xff);
  }
}

function doSbc(cpu: Cpu65C02, val: number): void {
  doAdc(cpu, val ^ 0xff);
}

function doCmp(cpu: Cpu65C02, reg: number, val: number): void {
  const diff = (reg - val) & 0x1ff;
  if (reg >= val) cpu.p |= FLAG_C;
  else cpu.p &= ~FLAG_C;
  setNZ(cpu, diff & 0xff);
}

function pushRead(cpu: Cpu65C02, addr: number, sync: boolean, onDone: (c: Cpu65C02, v: number) => void): void {
  cpu.queue.push({ kind: 'read', addr: addr & 0xffff, data: 0, sync, onDone });
}

function pushWrite(cpu: Cpu65C02, addr: number, data: number, onDone?: (c: Cpu65C02) => void): void {
  cpu.queue.push({
    kind: 'write',
    addr: addr & 0xffff,
    data: data & 0xff,
    sync: false,
    onDone: (c) => {
      if (onDone) onDone(c);
    },
  });
}

function scheduleReset(cpu: Cpu65C02): void {
  cpu.a = 0;
  cpu.x = 0;
  cpu.y = 0;
  cpu.sp = 0xfd;
  cpu.p = FLAG_I | FLAG_U;
  cpu.halted = false;
  cpu.waiting = false;
  cpu.queue = [];
  cpu.activeBus = null;
  cpu.lastInstr = 'RESET ($FFFC)';

  let lo = 0;
  pushRead(cpu, 0xfffc, false, (_c, v) => {
    lo = v;
  });
  pushRead(cpu, 0xfffd, false, (c, v) => {
    c.pc = ((v << 8) | lo) & 0xffff;
    c.lastInstr = `RESET -> $${hex(c.pc, 4)}`;
    scheduleFetch(c);
  });
}

function scheduleInterrupt(cpu: Cpu65C02, vectorLo: number, isBrk: boolean): void {
  const retPc = cpu.pc & 0xffff;
  const pSave = (cpu.p | FLAG_U | (isBrk ? FLAG_B : 0)) & 0xff;
  pushWrite(cpu, 0x0100 | cpu.sp, (retPc >> 8) & 0xff);
  cpu.sp = (cpu.sp - 1) & 0xff;
  pushWrite(cpu, 0x0100 | cpu.sp, retPc & 0xff);
  cpu.sp = (cpu.sp - 1) & 0xff;
  pushWrite(cpu, 0x0100 | cpu.sp, pSave);
  cpu.sp = (cpu.sp - 1) & 0xff;
  cpu.p |= FLAG_I;
  cpu.p &= ~FLAG_D;
  let lo = 0;
  pushRead(cpu, vectorLo, false, (_c, v) => {
    lo = v;
  });
  pushRead(cpu, vectorLo + 1, false, (c, v) => {
    c.pc = ((v << 8) | lo) & 0xffff;
    scheduleFetch(c);
  });
}

function scheduleFetch(cpu: Cpu65C02): void {
  if (cpu.halted || cpu.waiting) return;
  const opPc = cpu.pc & 0xffff;
  pushRead(cpu, opPc, true, (c, opcode) => {
    c.pc = (opPc + 1) & 0xffff;
    decodeAndSchedule(c, opcode);
  });
}

function applyReadOp(cpu: Cpu65C02, mn: string, val: number, addr?: number): void {
  switch (mn) {
    case 'LDA':
      cpu.a = setNZ(cpu, val);
      break;
    case 'LDX':
      cpu.x = setNZ(cpu, val);
      break;
    case 'LDY':
      cpu.y = setNZ(cpu, val);
      break;
    case 'AND':
      cpu.a = setNZ(cpu, cpu.a & val);
      break;
    case 'ORA':
      cpu.a = setNZ(cpu, cpu.a | val);
      break;
    case 'EOR':
      cpu.a = setNZ(cpu, cpu.a ^ val);
      break;
    case 'BIT': {
      if ((cpu.a & val) === 0) cpu.p |= FLAG_Z;
      else cpu.p &= ~FLAG_Z;
      if (addr !== undefined) {
        if (val & 0x80) cpu.p |= FLAG_N;
        else cpu.p &= ~FLAG_N;
        if (val & 0x40) cpu.p |= FLAG_V;
        else cpu.p &= ~FLAG_V;
      }
      break;
    }
    case 'ADC':
      doAdc(cpu, val);
      break;
    case 'SBC':
      doSbc(cpu, val);
      break;
    case 'CMP':
      doCmp(cpu, cpu.a, val);
      break;
    case 'CPX':
      doCmp(cpu, cpu.x, val);
      break;
    case 'CPY':
      doCmp(cpu, cpu.y, val);
      break;
    default:
      break;
  }
}

function computeRmw(cpu: Cpu65C02, mn: string, val: number): number {
  switch (mn) {
    case 'INC':
      return setNZ(cpu, (val + 1) & 0xff);
    case 'DEC':
      return setNZ(cpu, (val - 1) & 0xff);
    case 'ASL': {
      if (val & 0x80) cpu.p |= FLAG_C;
      else cpu.p &= ~FLAG_C;
      return setNZ(cpu, (val << 1) & 0xff);
    }
    case 'LSR': {
      if (val & 0x01) cpu.p |= FLAG_C;
      else cpu.p &= ~FLAG_C;
      return setNZ(cpu, (val >> 1) & 0xff);
    }
    case 'ROL': {
      const c = cpu.p & FLAG_C ? 1 : 0;
      if (val & 0x80) cpu.p |= FLAG_C;
      else cpu.p &= ~FLAG_C;
      return setNZ(cpu, ((val << 1) | c) & 0xff);
    }
    case 'ROR': {
      const c = cpu.p & FLAG_C ? 0x80 : 0;
      if (val & 0x01) cpu.p |= FLAG_C;
      else cpu.p &= ~FLAG_C;
      return setNZ(cpu, ((val >> 1) | c) & 0xff);
    }
    case 'TSB': {
      if ((cpu.a & val) === 0) cpu.p |= FLAG_Z;
      else cpu.p &= ~FLAG_Z;
      return (val | cpu.a) & 0xff;
    }
    case 'TRB': {
      if ((cpu.a & val) === 0) cpu.p |= FLAG_Z;
      else cpu.p &= ~FLAG_Z;
      return (val & ~cpu.a) & 0xff;
    }
    default:
      return val;
  }
}

function getWriteRegVal(cpu: Cpu65C02, mn: string): number {
  if (mn === 'STA') return cpu.a;
  if (mn === 'STX') return cpu.x;
  if (mn === 'STY') return cpu.y;
  return 0; // STZ
}

function decodeAndSchedule(cpu: Cpu65C02, opcode: number): void {
  const info = OP_TABLE[opcode];
  if (!info) {
    cpu.lastInstr = `NOP ($${hex(opcode, 2)})`;
    scheduleFetch(cpu);
    return;
  }

  const { mn, mode, writeOnly, rmw } = info;
  cpu.lastInstr = mn;

  // Implied & Accumulator instructions
  if (mode === 'IMP' || mode === 'ACC') {
    switch (mn) {
      case 'NOP':
        break;
      case 'TAX':
        cpu.x = setNZ(cpu, cpu.a);
        break;
      case 'TXA':
        cpu.a = setNZ(cpu, cpu.x);
        break;
      case 'TAY':
        cpu.y = setNZ(cpu, cpu.a);
        break;
      case 'TYA':
        cpu.a = setNZ(cpu, cpu.y);
        break;
      case 'TSX':
        cpu.x = setNZ(cpu, cpu.sp);
        break;
      case 'TXS':
        cpu.sp = cpu.x & 0xff;
        break;
      case 'INX':
        cpu.x = setNZ(cpu, (cpu.x + 1) & 0xff);
        break;
      case 'DEX':
        cpu.x = setNZ(cpu, (cpu.x - 1) & 0xff);
        break;
      case 'INY':
        cpu.y = setNZ(cpu, (cpu.y + 1) & 0xff);
        break;
      case 'DEY':
        cpu.y = setNZ(cpu, (cpu.y - 1) & 0xff);
        break;
      case 'CLC':
        cpu.p &= ~FLAG_C;
        break;
      case 'SEC':
        cpu.p |= FLAG_C;
        break;
      case 'CLI':
        cpu.p &= ~FLAG_I;
        break;
      case 'SEI':
        cpu.p |= FLAG_I;
        break;
      case 'CLV':
        cpu.p &= ~FLAG_V;
        break;
      case 'CLD':
        cpu.p &= ~FLAG_D;
        break;
      case 'SED':
        cpu.p |= FLAG_D;
        break;
      case 'INC':
      case 'DEC':
      case 'ASL':
      case 'LSR':
      case 'ROL':
      case 'ROR':
        cpu.a = computeRmw(cpu, mn, cpu.a);
        break;
      case 'PHA':
      case 'PHX':
      case 'PHY':
      case 'PHP': {
        const v =
          mn === 'PHA'
            ? cpu.a
            : mn === 'PHX'
              ? cpu.x
              : mn === 'PHY'
                ? cpu.y
                : (cpu.p | FLAG_B | FLAG_U) & 0xff;
        const sp = cpu.sp;
        cpu.sp = (cpu.sp - 1) & 0xff;
        pushWrite(cpu, 0x0100 | sp, v, (c) => scheduleFetch(c));
        return;
      }
      case 'PLA':
      case 'PLX':
      case 'PLY':
      case 'PLP': {
        cpu.sp = (cpu.sp + 1) & 0xff;
        pushRead(cpu, 0x0100 | cpu.sp, false, (c, v) => {
          if (mn === 'PLA') c.a = setNZ(c, v);
          else if (mn === 'PLX') c.x = setNZ(c, v);
          else if (mn === 'PLY') c.y = setNZ(c, v);
          else c.p = (v & ~FLAG_B) | FLAG_U;
          scheduleFetch(c);
        });
        return;
      }
      case 'RTS': {
        let lo = 0;
        cpu.sp = (cpu.sp + 1) & 0xff;
        pushRead(cpu, 0x0100 | cpu.sp, false, (_c, v) => {
          lo = v;
        });
        cpu.sp = (cpu.sp + 1) & 0xff;
        pushRead(cpu, 0x0100 | cpu.sp, false, (c, v) => {
          c.pc = (((v << 8) | lo) + 1) & 0xffff;
          scheduleFetch(c);
        });
        return;
      }
      case 'RTI': {
        let lo = 0;
        cpu.sp = (cpu.sp + 1) & 0xff;
        pushRead(cpu, 0x0100 | cpu.sp, false, (c, v) => {
          c.p = (v & ~FLAG_B) | FLAG_U;
        });
        cpu.sp = (cpu.sp + 1) & 0xff;
        pushRead(cpu, 0x0100 | cpu.sp, false, (_c, v) => {
          lo = v;
        });
        cpu.sp = (cpu.sp + 1) & 0xff;
        pushRead(cpu, 0x0100 | cpu.sp, false, (c, v) => {
          c.pc = ((v << 8) | lo) & 0xffff;
          scheduleFetch(c);
        });
        return;
      }
      case 'BRK': {
        cpu.pc = (cpu.pc + 1) & 0xffff;
        scheduleInterrupt(cpu, 0xfffe, true);
        return;
      }
      case 'WAI':
        cpu.waiting = true;
        return;
      case 'STP':
        cpu.halted = true;
        return;
      default:
        break;
    }
    scheduleFetch(cpu);
    return;
  }

  // Immediate
  if (mode === 'IMM') {
    const immAddr = cpu.pc;
    cpu.pc = (cpu.pc + 1) & 0xffff;
    pushRead(cpu, immAddr, false, (c, val) => {
      c.lastInstr = `${mn} #$${hex(val, 2)}`;
      applyReadOp(c, mn, val);
      scheduleFetch(c);
    });
    return;
  }

  // Relative branches
  if (mode === 'REL') {
    const relAddr = cpu.pc;
    cpu.pc = (cpu.pc + 1) & 0xffff;
    pushRead(cpu, relAddr, false, (c, raw) => {
      const off = raw < 128 ? raw : raw - 256;
      const target = (c.pc + off) & 0xffff;
      c.lastInstr = `${mn} $${hex(target, 4)}`;
      const take =
        mn === 'BRA' ||
        (mn === 'BPL' && !(c.p & FLAG_N)) ||
        (mn === 'BMI' && Boolean(c.p & FLAG_N)) ||
        (mn === 'BVC' && !(c.p & FLAG_V)) ||
        (mn === 'BVS' && Boolean(c.p & FLAG_V)) ||
        (mn === 'BCC' && !(c.p & FLAG_C)) ||
        (mn === 'BCS' && Boolean(c.p & FLAG_C)) ||
        (mn === 'BNE' && !(c.p & FLAG_Z)) ||
        (mn === 'BEQ' && Boolean(c.p & FLAG_Z));
      if (take) c.pc = target;
      scheduleFetch(c);
    });
    return;
  }

  // Helper once effective address is resolved
  const finishWithEA = (c: Cpu65C02, ea: number) => {
    const addr = ea & 0xffff;
    c.lastInstr = `${mn} $${hex(addr, 4)}`;
    if (mn === 'JMP') {
      c.pc = addr;
      scheduleFetch(c);
      return;
    }
    if (mn === 'JSR') {
      const ret = (c.pc - 1) & 0xffff;
      pushWrite(c, 0x0100 | c.sp, (ret >> 8) & 0xff);
      c.sp = (c.sp - 1) & 0xff;
      pushWrite(c, 0x0100 | c.sp, ret & 0xff, (cc) => {
        cc.pc = addr;
        scheduleFetch(cc);
      });
      c.sp = (c.sp - 1) & 0xff;
      return;
    }
    if (writeOnly) {
      pushWrite(c, addr, getWriteRegVal(c, mn), (cc) => scheduleFetch(cc));
      return;
    }
    if (rmw) {
      pushRead(c, addr, false, (cc, val) => {
        const res = computeRmw(cc, mn, val);
        pushWrite(cc, addr, res, (ccc) => scheduleFetch(ccc));
      });
      return;
    }
    pushRead(c, addr, false, (cc, val) => {
      applyReadOp(cc, mn, val, addr);
      scheduleFetch(cc);
    });
  };

  // Zero-page modes (1 operand byte)
  if (mode === 'ZP' || mode === 'ZPX' || mode === 'ZPY') {
    const p = cpu.pc;
    cpu.pc = (cpu.pc + 1) & 0xffff;
    pushRead(cpu, p, false, (c, zp) => {
      const ea = mode === 'ZPX' ? (zp + c.x) & 0xff : mode === 'ZPY' ? (zp + c.y) & 0xff : zp;
      finishWithEA(c, ea);
    });
    return;
  }

  // Indirect Zero Page modes
  if (mode === 'INDZP' || mode === 'INDX' || mode === 'INDY') {
    const p = cpu.pc;
    cpu.pc = (cpu.pc + 1) & 0xffff;
    pushRead(cpu, p, false, (c, zp) => {
      const ptr = mode === 'INDX' ? (zp + c.x) & 0xff : zp;
      let lo = 0;
      pushRead(c, ptr, false, (_cc, v) => {
        lo = v;
      });
      pushRead(c, (ptr + 1) & 0xff, false, (cc, hi) => {
        const base = (hi << 8) | lo;
        const ea = mode === 'INDY' ? (base + cc.y) & 0xffff : base;
        finishWithEA(cc, ea);
      });
    });
    return;
  }

  // Absolute & Indirect-Absolute modes (2 operand bytes)
  const pLo = cpu.pc;
  const pHi = (cpu.pc + 1) & 0xffff;
  cpu.pc = (cpu.pc + 2) & 0xffff;
  let loByte = 0;
  pushRead(cpu, pLo, false, (_c, v) => {
    loByte = v;
  });
  pushRead(cpu, pHi, false, (c, hiByte) => {
    const abs = ((hiByte << 8) | loByte) & 0xffff;
    if (mode === 'IND' || mode === 'ABSINDX') {
      const ptr = mode === 'ABSINDX' ? (abs + c.x) & 0xffff : abs;
      let jLo = 0;
      pushRead(c, ptr, false, (_cc, v) => {
        jLo = v;
      });
      pushRead(c, (ptr + 1) & 0xffff, false, (cc, jHi) => {
        finishWithEA(cc, (jHi << 8) | jLo);
      });
      return;
    }
    const ea =
      mode === 'ABSX'
        ? (abs + c.x) & 0xffff
        : mode === 'ABSY'
          ? (abs + c.y) & 0xffff
          : abs;
    finishWithEA(c, ea);
  });
}

function initCpu(): Cpu65C02 {
  const cpu: Cpu65C02 = {
    a: 0,
    x: 0,
    y: 0,
    sp: 0xfd,
    pc: 0x8000,
    p: FLAG_I | FLAG_U,
    cycles: 0,
    halted: false,
    waiting: false,
    lastInstr: 'RESET',
    prevClk: false,
    prevNmi: true,
    nmiPending: false,
    queue: [],
    activeBus: null,
    lastAddr: 0xfffc,
    lastData: 0,
    lastRwb: true,
  };
  scheduleReset(cpu);
  return cpu;
}

export function stepCpu65C02(
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
  _config: Record<string, unknown>,
  ctx: RetroStepContext,
): Record<string, LogicLevel> {
  let cpu = state._cpu65c02 as Cpu65C02 | undefined;
  if (!cpu) {
    cpu = initCpu();
    state._cpu65c02 = cpu;
  }

  const out: Record<string, LogicLevel> = {};
  const clk = isHigh(inputs, 'PHI2');
  const inReset = isActiveLow(inputs, '/RES');
  const irqLow = isActiveLow(inputs, '/IRQ');
  const nmiHigh = !isActiveLow(inputs, '/NMI');

  if (cpu.prevNmi && !nmiHigh) {
    cpu.nmiPending = true;
  }
  cpu.prevNmi = nmiHigh;

  if (inReset) {
    scheduleReset(cpu);
  } else if (!cpu.prevClk && clk) {
    // Rising edge of PHI2: start next bus cycle and drive address/control/(write data)
    if (cpu.waiting && (irqLow || cpu.nmiPending)) {
      cpu.waiting = false;
    }
    if (!cpu.activeBus && cpu.queue.length === 0 && !cpu.halted && !cpu.waiting) {
      if (cpu.nmiPending) {
        cpu.nmiPending = false;
        scheduleInterrupt(cpu, 0xfffa, false);
      } else if (irqLow && !(cpu.p & FLAG_I)) {
        scheduleInterrupt(cpu, 0xfffe, false);
      } else {
        scheduleFetch(cpu);
      }
    }
    cpu.activeBus = cpu.queue.shift() ?? null;
    if (cpu.activeBus) {
      cpu.cycles++;
      cpu.lastAddr = cpu.activeBus.addr;
      cpu.lastRwb = cpu.activeBus.kind === 'read';
      if (cpu.activeBus.kind === 'write') {
        cpu.lastData = cpu.activeBus.data;
      }
    }
  } else if (cpu.prevClk && !clk) {
    // Falling edge of PHI2: sample settled read data from D0..D7 and complete bus step
    if (cpu.activeBus) {
      const step = cpu.activeBus;
      cpu.activeBus = null;
      if (step.kind === 'read') {
        const val = readBus(inputs, 'D', 8);
        cpu.lastData = val;
        step.onDone(cpu, val);
      } else {
        step.onDone(cpu, step.data);
      }
      // Check interrupts cleanly between instructions (when queue becomes empty)
      if (cpu.queue.length === 0 && !cpu.halted && !cpu.waiting) {
        if (cpu.nmiPending) {
          cpu.nmiPending = false;
          scheduleInterrupt(cpu, 0xfffa, false);
        } else if (irqLow && !(cpu.p & FLAG_I)) {
          scheduleInterrupt(cpu, 0xfffe, false);
        }
      }
    }
  }
  cpu.prevClk = clk;

  // Drive physical pins
  writeBus(out, 'A', 16, cpu.lastAddr);
  if (clk && cpu.activeBus) {
    out.RWB = cpu.activeBus.kind === 'read' ? '1' : '0';
    out.SYNC = cpu.activeBus.sync ? '1' : '0';
    if (cpu.activeBus.kind === 'write') {
      writeBus(out, 'D', 8, cpu.activeBus.data);
    }
  } else {
    out.RWB = '1';
    out.SYNC = '0';
  }

  const p = cpu.p;
  const flags =
    (p & FLAG_N ? 'N' : 'n') +
    (p & FLAG_V ? 'V' : 'v') +
    '-' +
    (p & FLAG_B ? 'B' : 'b') +
    (p & FLAG_D ? 'D' : 'd') +
    (p & FLAG_I ? 'I' : 'i') +
    (p & FLAG_Z ? 'Z' : 'z') +
    (p & FLAG_C ? 'C' : 'c');

  const debug: CpuDebugState = {
    arch: '65C02',
    pc: `$${hex(cpu.pc, 4)}`,
    lastInstr: cpu.lastInstr,
    busOp: inReset
      ? 'RESET'
      : cpu.halted
        ? 'STP'
        : cpu.activeBus
          ? cpu.activeBus.sync
            ? 'FETCH'
            : cpu.activeBus.kind === 'read'
              ? 'READ'
              : 'WRITE'
          : 'PHI1',
    busAddr: `$${hex(cpu.lastAddr, 4)}`,
    busData: `$${hex(cpu.lastData, 2)}`,
    cycles: cpu.cycles,
    halted: cpu.halted,
    registers: [
      { name: 'A', value: `$${hex(cpu.a, 2)}` },
      { name: 'X', value: `$${hex(cpu.x, 2)}` },
      { name: 'Y', value: `$${hex(cpu.y, 2)}` },
      { name: 'SP', value: `$${hex(cpu.sp, 2)}` },
      { name: 'P', value: `$${hex(cpu.p, 2)}` },
    ],
    flags,
  };
  state._cpuDebug = debug;

  return out;
}
