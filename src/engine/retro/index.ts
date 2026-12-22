import { LogicLevel } from '../../types/circuit';
import { RetroStepContext } from './busHelpers';
import { stepCpu65C02 } from './cpu65c02';
import { stepCpu68000 } from './cpu68000';
import { stepCpuAm188 } from './cpuAm188';
import { stepCpuZ80 } from './cpuZ80';
import {
  stepAcia6551,
  stepAcia6850,
  stepMem16,
  stepPia6821,
  stepPpi8255,
  stepRam62256,
  stepRom28C256,
  stepUsart8251,
  stepVia6522,
  stepZ80Ctc,
  stepZ80Pio,
  stepZ80Sio,
} from './peripherals';

export type RetroChipId =
  | 'w65c02s'
  | 'z80'
  | 'z180'
  | 'mc68000'
  | 'am188'
  | 'rom_28c256'
  | 'ram_62256'
  | 'mem_68k_16'
  | 'via_6522'
  | 'acia_6551'
  | 'z80_pio'
  | 'z80_sio'
  | 'z80_ctc'
  | 'pia_6821'
  | 'acia_6850'
  | 'ppi_8255'
  | 'usart_8251';

export const retroEngine = {
  step(
    chipId: RetroChipId,
    inputs: Record<string, LogicLevel>,
    state: Record<string, unknown>,
    config: Record<string, unknown>,
    ctx: RetroStepContext,
  ): Record<string, LogicLevel> {
    switch (chipId) {
      case 'w65c02s':
        return stepCpu65C02(inputs, state, config, ctx);
      case 'z80':
        return stepCpuZ80(inputs, state, config, ctx, false);
      case 'z180':
        return stepCpuZ80(inputs, state, config, ctx, true);
      case 'mc68000':
        return stepCpu68000(inputs, state, config, ctx);
      case 'am188':
        return stepCpuAm188(inputs, state, config, ctx);
      case 'rom_28c256':
        return stepRom28C256(inputs, state, config);
      case 'ram_62256':
        return stepRam62256(inputs, state, config, ctx);
      case 'mem_68k_16':
        return stepMem16(inputs, state, config, ctx);
      case 'via_6522':
        return stepVia6522(inputs, state, config, ctx);
      case 'acia_6551':
        return stepAcia6551(inputs, state, config, ctx);
      case 'z80_pio':
        return stepZ80Pio(inputs, state, config, ctx);
      case 'z80_sio':
        return stepZ80Sio(inputs, state, config, ctx);
      case 'z80_ctc':
        return stepZ80Ctc(inputs, state, config, ctx);
      case 'pia_6821':
        return stepPia6821(inputs, state, config, ctx);
      case 'acia_6850':
        return stepAcia6850(inputs, state, config, ctx);
      case 'ppi_8255':
        return stepPpi8255(inputs, state, config, ctx);
      case 'usart_8251':
        return stepUsart8251(inputs, state, config, ctx);
      default:
        return {};
    }
  },
};

export * from './busHelpers';
