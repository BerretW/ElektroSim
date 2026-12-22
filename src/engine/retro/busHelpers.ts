import { LogicLevel } from '../../types/circuit';

export interface CpuDebugState {
  arch: '65C02' | 'Z80' | 'Z180' | 'MC68000' | 'AM188';
  pc: string;
  lastInstr: string;
  busOp: string;
  busAddr: string;
  busData: string;
  cycles: number;
  halted: boolean;
  registers: Array<{ name: string; value: string }>;
  flags: string;
}

export interface UartDebugState {
  chip: string;
  txLog: string;
  rxQueueLen: number;
  statusHex: string;
  irqActive: boolean;
}

export interface MemoryDebugState {
  chip: string;
  kind: 'rom' | 'ram' | 'mem16';
  lastAddr: string;
  lastData: string;
  lastOp: 'IDLE' | 'READ' | 'WRITE';
  previewLines: string[];
}

export interface RetroStepContext {
  instanceId: string;
  simTimeMs: number;
  tick: number;
  pass: number;
}

export function isHigh(inputs: Record<string, LogicLevel>, pin: string): boolean {
  return inputs[pin] === '1';
}

export function isLow(inputs: Record<string, LogicLevel>, pin: string): boolean {
  return inputs[pin] === '0';
}

/** Active-low input where floating ('Z') is treated as inactive HIGH (pull-up) */
export function isActiveLow(inputs: Record<string, LogicLevel>, pin: string): boolean {
  return inputs[pin] === '0';
}

/** Active-low enable where floating ('Z') is treated as enabled LOW when optional */
export function isActiveLowOrFloat(inputs: Record<string, LogicLevel>, pin: string): boolean {
  const v = inputs[pin];
  return v === '0' || v === 'Z' || v === undefined;
}

export function readBus(
  inputs: Record<string, LogicLevel>,
  prefix: string,
  bits: number,
  startBit = 0,
): number {
  let val = 0;
  for (let i = 0; i < bits; i++) {
    if (inputs[`${prefix}${startBit + i}`] === '1') {
      val |= 1 << i;
    }
  }
  return val >>> 0;
}

export function writeBus(
  out: Record<string, LogicLevel>,
  prefix: string,
  bits: number,
  value: number,
  startBit = 0,
): void {
  const v = value >>> 0;
  for (let i = 0; i < bits; i++) {
    out[`${prefix}${startBit + i}`] = ((v >>> i) & 1) === 1 ? '1' : '0';
  }
}

export function hex(value: number, digits = 2): string {
  return (value >>> 0).toString(16).toUpperCase().padStart(digits, '0');
}

/**
 * Parses a human-readable hex ROM image into a byte array.
 * Supports:
 *   - Plain hex bytes: "A9 01 8D 00 60"
 *   - Address-prefixed lines: "8000: A9 01 8D 00 60" or "FFFC: 00 80"
 *   - Comments starting with // or ; or #
 */
export function parseHexImage(
  text: string,
  byteSize: number,
  baseAddr = 0,
  fillByte = 0xea,
): Uint8Array {
  const mem = new Uint8Array(byteSize);
  mem.fill(fillByte & 0xff);
  if (!text || !text.trim()) return mem;

  let cursor = 0;
  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.replace(/(\/\/|;|#).*$/, '').trim();
    if (!line) continue;

    let payload = line;
    const addrMatch = line.match(/^([0-9a-fA-F]{1,8})\s*:\s*(.*)$/);
    if (addrMatch) {
      const rawAddr = parseInt(addrMatch[1], 16);
      if (Number.isFinite(rawAddr)) {
        if (rawAddr >= baseAddr && rawAddr < baseAddr + byteSize) {
          cursor = rawAddr - baseAddr;
        } else {
          cursor = rawAddr & (byteSize - 1);
        }
      }
      payload = addrMatch[2];
    }

    const tokens = payload.trim().split(/[\s,]+/).filter(Boolean);
    for (const tok of tokens) {
      if (/^[0-9a-fA-F]{2}$/.test(tok)) {
        if (cursor >= 0 && cursor < byteSize) {
          mem[cursor] = parseInt(tok, 16) & 0xff;
        }
        cursor++;
      } else if (/^[0-9a-fA-F]{4}$/.test(tok)) {
        // Allow 16-bit big-endian word tokens (handy for 68000 ROMs!)
        const w = parseInt(tok, 16);
        if (cursor >= 0 && cursor < byteSize) mem[cursor] = (w >> 8) & 0xff;
        cursor++;
        if (cursor >= 0 && cursor < byteSize) mem[cursor] = w & 0xff;
        cursor++;
      }
    }
  }

  return mem;
}

export function formatRamPreview(mem: Uint8Array, baseAddr = 0, maxLines = 10): string[] {
  const lines: string[] = [];
  const totalRows = Math.floor(mem.length / 8);
  for (let row = 0; row < totalRows && lines.length < maxLines; row++) {
    const off = row * 8;
    let nonZero = row === 0;
    if (!nonZero) {
      for (let i = 0; i < 8; i++) {
        if (mem[off + i] !== 0) {
          nonZero = true;
          break;
        }
      }
    }
    if (!nonZero) continue;
    const bytes: string[] = [];
    for (let i = 0; i < 8; i++) bytes.push(hex(mem[off + i], 2));
    lines.push(`${hex(baseAddr + off, 4)}: ${bytes.join(' ')}`);
  }
  return lines;
}
