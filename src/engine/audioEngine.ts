import { SoundChipDebugState } from '../types/circuit';

interface VoiceNodes {
  osc: OscillatorNode;
  gain: GainNode;
}

/**
 * Real-time Web Audio Synthesizer Engine for SN76489AN, SAA1099, and Piezo Buzzers.
 * Starts silently until user clicks "Zapnout zvuk" (browser autoplay policy).
 */
class LabAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private enabled = false;
  private volume = 0.25;
  private voices = new Map<string, VoiceNodes>();
  private soundStates: Record<string, SoundChipDebugState> = {};

  public isEnabled(): boolean {
    return this.enabled;
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.ctx.currentTime, 0.015);
    }
  }

  public toggle(enable?: boolean): boolean {
    const next = enable !== undefined ? enable : !this.enabled;
    this.enabled = next;

    if (next) {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
          this.masterGain = this.ctx.createGain();
          this.masterGain.gain.value = this.volume;
          this.masterGain.connect(this.ctx.destination);
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015);
      }
    } else if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.015);
    }

    return this.enabled;
  }

  public silenceAll(): void {
    this.soundStates = {};
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const voice of this.voices.values()) {
      voice.gain.gain.setTargetAtTime(0, now, 0.015);
    }
  }

  public silenceInstance(instanceId: string): void {
    delete this.soundStates[instanceId];
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const prefix = `${instanceId}:`;
    for (const [key, voice] of this.voices.entries()) {
      if (key.startsWith(prefix)) {
        voice.gain.gain.setTargetAtTime(0, now, 0.015);
      }
    }
  }

  public clearDeletedInstances(activeIds: Set<string>): void {
    for (const [key, voice] of this.voices.entries()) {
      const instId = key.split(':')[0];
      if (!activeIds.has(instId)) {
        try {
          voice.osc.stop();
          voice.osc.disconnect();
          voice.gain.disconnect();
        } catch {
          // ignore
        }
        this.voices.delete(key);
      }
    }
    for (const instId of Object.keys(this.soundStates)) {
      if (!activeIds.has(instId)) {
        delete this.soundStates[instId];
      }
    }
  }

  private ensureVoice(key: string, wave: OscillatorType): VoiceNodes | null {
    if (!this.ctx || !this.masterGain) return null;
    let voice = this.voices.get(key);
    if (!voice) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = wave;
      osc.frequency.value = 440;
      gain.gain.value = 0;
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start();
      voice = { osc, gain };
      this.voices.set(key, voice);
    }
    return voice;
  }

  public updateSn76489(
    instanceId: string,
    channels: SoundChipDebugState['channels'],
    lastCommandHex: string,
  ): void {
    this.soundStates[instanceId] = {
      chipType: 'sn76489',
      channels,
      lastCommandHex,
    };
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    channels.forEach((ch, idx) => {
      const voice = this.ensureVoice(`${instanceId}:sn:${idx}`, idx === 3 ? 'sawtooth' : 'square');
      if (!voice) return;
      voice.osc.frequency.setTargetAtTime(ch.freqHz, now, 0.008);
      voice.gain.gain.setTargetAtTime(ch.active ? ch.volume * 0.25 : 0, now, 0.01);
    });
  }

  public updateSaa1099(
    instanceId: string,
    channels: SoundChipDebugState['channels'],
    lastCommandHex: string,
  ): void {
    this.soundStates[instanceId] = {
      chipType: 'saa1099',
      channels,
      lastCommandHex,
    };
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    channels.forEach((ch, idx) => {
      const voice = this.ensureVoice(`${instanceId}:saa:${idx}`, 'square');
      if (!voice) return;
      voice.osc.frequency.setTargetAtTime(ch.freqHz, now, 0.008);
      voice.gain.gain.setTargetAtTime(ch.active ? ch.volume * 0.18 : 0, now, 0.01);
    });
  }

  public setBuzzer(instanceId: string, active: boolean, freqHz: number): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const voice = this.ensureVoice(`${instanceId}:bz`, 'square');
    if (!voice) return;
    voice.osc.frequency.setTargetAtTime(Math.max(80, Math.min(8000, freqHz)), now, 0.005);
    voice.gain.gain.setTargetAtTime(active ? 0.22 : 0, now, 0.008);
  }

  public getSoundStates(): Record<string, SoundChipDebugState> {
    return { ...this.soundStates };
  }
}

export const labAudioEngine = new LabAudioEngine();
