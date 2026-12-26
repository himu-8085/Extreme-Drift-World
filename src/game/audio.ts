import { EngineType } from './types';

export class EngineAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;

  private screechFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;

  private nitroFilter: BiquadFilterNode | null = null;
  private nitroGain: GainNode | null = null;

  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private volume = 0.7;
  private unlocked = false;
  private lastGear = 1;
  private lastThrottle = 0;

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : this.volume * 0.38;
      master.connect(ctx.destination);
      this.masterGain = master;

      // White noise buffer (2 seconds looped)
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;

      // Engine dual oscillators through lowpass filter
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 380;
      engFilter.Q.value = 2.6;

      const engGain = ctx.createGain();
      engGain.gain.value = 0.0;
      engFilter.connect(engGain);
      engGain.connect(master);

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 55;
      osc1.connect(engFilter);
      osc1.start();

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 110;
      osc2.connect(engFilter);
      osc2.start();

      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;
      this.engineFilter = engFilter;
      this.engineGain = engGain;

      // Turbo spool whine
      const tOsc = ctx.createOscillator();
      tOsc.type = 'sine';
      tOsc.frequency.value = 800;
      const tGain = ctx.createGain();
      tGain.gain.value = 0;
      tOsc.connect(tGain);
      tGain.connect(master);
      tOsc.start();
      this.turboOsc = tOsc;
      this.turboGain = tGain;

      // Tire screech noise
      const screechSrc = ctx.createBufferSource();
      screechSrc.buffer = buf;
      screechSrc.loop = true;
      const sFilter = ctx.createBiquadFilter();
      sFilter.type = 'bandpass';
      sFilter.frequency.value = 1650;
      sFilter.Q.value = 6.5;
      const sGain = ctx.createGain();
      sGain.gain.value = 0;
      screechSrc.connect(sFilter);
      sFilter.connect(sGain);
      sGain.connect(master);
      screechSrc.start();
      this.screechFilter = sFilter;
      this.screechGain = sGain;

      // Nitro jet roar
      const nitroSrc = ctx.createBufferSource();
      nitroSrc.buffer = buf;
      nitroSrc.loop = true;
      const nFilter = ctx.createBiquadFilter();
      nFilter.type = 'bandpass';
      nFilter.frequency.value = 320;
      nFilter.Q.value = 0.8;
      const nGain = ctx.createGain();
      nGain.gain.value = 0;
      nitroSrc.connect(nFilter);
      nFilter.connect(nGain);
      nGain.connect(master);
      nitroSrc.start();
      this.nitroFilter = nFilter;
      this.nitroGain = nGain;

      // Rain ambience
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = buf;
      rainSrc.loop = true;
      const rFilter = ctx.createBiquadFilter();
      rFilter.type = 'highpass';
      rFilter.frequency.value = 1100;
      const rGain = ctx.createGain();
      rGain.gain.value = 0;
      rainSrc.connect(rFilter);
      rFilter.connect(rGain);
      rGain.connect(master);
      rainSrc.start();
      this.rainFilter = rFilter;
      this.rainGain = rGain;

      this.unlocked = true;
    } catch {
      // Audio unavailable
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume * 0.38, this.ctx.currentTime, 0.05);
    }
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume * 0.38, this.ctx.currentTime, 0.05);
    }
  }

  public update(params: {
    rpmNorm: number; // 0..1
    throttle: number; // 0..1
    gear: number;
    slip: number; // 0..1
    surface: string;
    nitro: boolean;
    rain: boolean;
    engineType: EngineType;
    speedKmh: number;
    active: boolean;
  }): void {
    if (!this.ctx || !this.unlocked || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter || !this.engineGain) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!params.active || this.muted) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.screechGain?.gain.setTargetAtTime(0, now, 0.05);
      this.nitroGain?.gain.setTargetAtTime(0, now, 0.05);
      this.turboGain?.gain.setTargetAtTime(0, now, 0.05);
      this.rainGain?.gain.setTargetAtTime(0, now, 0.15);
      return;
    }

    // Engine character per type
    let baseFreq = 46;
    let ratio = 2.0;
    let wave1: OscillatorType = 'sawtooth';
    let wave2: OscillatorType = 'triangle';
    let filterMult = 950;
    if (params.engineType === 'v12') {
      baseFreq = 58;
      ratio = 1.5;
      filterMult = 1350;
    } else if (params.engineType === 'v10') {
      baseFreq = 54;
      ratio = 2.5;
      filterMult = 1280;
    } else if (params.engineType === 'v8') {
      baseFreq = 38;
      ratio = 1.33;
      filterMult = 760;
    } else if (params.engineType === 'rotary') {
      baseFreq = 68;
      ratio = 3.0;
      wave1 = 'square';
      filterMult = 1400;
    } else if (params.engineType === 'ev') {
      baseFreq = 120;
      ratio = 2.0;
      wave1 = 'sine';
      wave2 = 'triangle';
      filterMult = 2200;
    }
    if (this.engineOsc1.type !== wave1) this.engineOsc1.type = wave1;
    if (this.engineOsc2.type !== wave2) this.engineOsc2.type = wave2;

    const pitch = baseFreq + params.rpmNorm * (params.engineType === 'ev' ? 520 : baseFreq * 3.6);
    this.engineOsc1.frequency.setTargetAtTime(pitch, now, 0.03);
    this.engineOsc2.frequency.setTargetAtTime(pitch * ratio, now, 0.03);
    this.engineFilter.frequency.setTargetAtTime(
      210 + params.rpmNorm * filterMult + params.throttle * 340,
      now,
      0.04,
    );
    const engLevel = params.engineType === 'ev'
      ? 0.05 + (params.speedKmh / 400) * 0.14
      : 0.10 + params.throttle * 0.12 + params.rpmNorm * 0.08;
    this.engineGain.gain.setTargetAtTime(engLevel, now, 0.05);

    // Exhaust pop on upshift
    if (params.gear > this.lastGear && params.gear >= 2 && params.engineType !== 'ev') {
      this.playExhaustPop();
    }
    // Turbo BOV chirp on throttle lift
    if (this.lastThrottle > 0.65 && params.throttle < 0.2 && params.rpmNorm > 0.55 && params.engineType !== 'ev') {
      this.playBlowOff();
    }
    this.lastGear = params.gear;
    this.lastThrottle = params.throttle;

    // Turbo whine
    if (this.turboOsc && this.turboGain) {
      const hasTurbo = params.engineType === 'turbo4' || params.engineType === 'v12' || params.engineType === 'ev';
      const tLevel = hasTurbo ? Math.max(0, params.rpmNorm - 0.35) * params.throttle * 0.045 : 0;
      this.turboOsc.frequency.setTargetAtTime(750 + params.rpmNorm * 1600, now, 0.05);
      this.turboGain.gain.setTargetAtTime(tLevel, now, 0.05);
    }

    // Tire screech / gravel skid
    if (this.screechFilter && this.screechGain) {
      const isLoose = params.surface === 'dirt' || params.surface === 'sand' || params.surface === 'grass';
      this.screechFilter.frequency.setTargetAtTime(isLoose ? 420 : 1550 + params.slip * 400, now, 0.05);
      this.screechFilter.Q.setTargetAtTime(isLoose ? 1.4 : 6.0, now, 0.05);
      const sVol = Math.min(1, params.slip) * (isLoose ? 0.16 : 0.14);
      this.screechGain.gain.setTargetAtTime(sVol, now, 0.04);
    }

    // Nitro roar
    if (this.nitroFilter && this.nitroGain) {
      this.nitroFilter.frequency.setTargetAtTime(params.nitro ? 420 : 220, now, 0.06);
      this.nitroGain.gain.setTargetAtTime(params.nitro ? 0.28 : 0, now, 0.06);
    }

    // Rain ambience
    if (this.rainGain && this.rainFilter) {
      this.rainGain.gain.setTargetAtTime(params.rain ? 0.08 : 0, now, 0.25);
    }
  }

  public playImpact(strength: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(1, Math.max(0.15, strength)) * 0.55;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(260 + strength * 420, now);
    filter.frequency.exponentialRampToValueAtTime(60, now + 0.22);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.25);
  }

  public playChime(kind: 'checkpoint' | 'bank' | 'complete' | 'fail'): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs =
      kind === 'complete'
        ? [523, 659, 784, 1046]
        : kind === 'checkpoint'
        ? [587, 880]
        : kind === 'bank'
        ? [660, 990]
        : [260, 196];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = kind === 'fail' ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.065);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now + idx * 0.065);
      gain.gain.linearRampToValueAtTime(0.14, now + idx * 0.065 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.065 + 0.24);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.26);
    });
  }

  private playExhaustPop(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.1);
  }

  private playBlowOff(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.frequency.exponentialRampToValueAtTime(900, now + 0.18);
    filter.Q.value = 3.5;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.22);
  }

  public dispose(): void {
    try {
      this.engineOsc1?.stop();
      this.engineOsc2?.stop();
      this.turboOsc?.stop();
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.unlocked = false;
  }
}
