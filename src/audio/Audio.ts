/**
 * Som 100% sintetizado em WebAudio (sem ficheiros): tiros por arma, disparos inimigos com
 * posição estéreo e atenuação pela distância, explosões, passos, recarga, marcadores de acerto,
 * avisos de vaga e vento ambiente.
 */
export type Sound =
  | 'ar' | 'shotgun' | 'sniper' | 'pistol' | 'hit' | 'headshot' | 'kill' | 'reload' | 'reloaded' | 'empty'
  | 'switch' | 'step' | 'jump' | 'land' | 'hurt' | 'wave' | 'waveClear' | 'pickup' | 'throw' | 'click' | 'heartbeat' | 'mantle';

export class Audio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private noise!: AudioBuffer;
  private wind: AudioBufferSourceNode | null = null;
  private windGain!: GainNode;
  volume = 0.8;

  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      this.master.connect(comp).connect(this.ctx.destination);
      this.sfx = this.ctx.createGain();
      this.sfx.connect(this.master);
      // Eco de cidade: resposta de impulso gerada (ruído com decaimento), mistura discreta
      const rate = this.ctx.sampleRate;
      const ir = this.ctx.createBuffer(2, Math.floor(rate * 1.3), rate);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3.2 * (i < rate * 0.012 ? 0 : 1);
      }
      const verb = this.ctx.createConvolver();
      verb.buffer = ir;
      const wet = this.ctx.createGain();
      wet.gain.value = 0.22;
      this.sfx.connect(verb).connect(wet).connect(this.master);
      const len = this.ctx.sampleRate * 1.5;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0;
      this.windGain.connect(this.master);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  suspend(): void { void this.ctx?.suspend(); }
  resume(): void { if (this.ctx?.state === 'suspended') void this.ctx.resume(); }

  /** Vento contínuo e discreto (ambiente do deserto). */
  ambience(on: boolean): void {
    const c = this.ctx;
    if (!c) return;
    if (on && !this.wind) {
      const src = c.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 420;
      f.Q.value = 0.6;
      const lfo = c.createOscillator();
      lfo.frequency.value = 0.13;
      const lg = c.createGain();
      lg.gain.value = 180;
      lfo.connect(lg).connect(f.frequency);
      lfo.start();
      src.connect(f).connect(this.windGain);
      src.start();
      this.wind = src;
    }
    this.windGain.gain.setTargetAtTime(on ? 0.05 : 0, c.currentTime, 0.5);
  }

  private noiseHit(t: number, dur: number, freq: number, gain: number, type: BiquadFilterType, dest: AudioNode, q = 0.8): void {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  private tone(t: number, f0: number, f1: number, dur: number, gain: number, type: OscillatorType, dest: AudioNode): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** Tiro de uma arma (o próprio jogador). */
  private gun(t: number, kind: string, dest: AudioNode, k = 1): void {
    switch (kind) {
      case 'ar':
        this.noiseHit(t, 0.16, 2400, 0.75 * k, 'lowpass', dest);
        this.noiseHit(t, 0.05, 5200, 0.35 * k, 'highpass', dest);
        this.tone(t, 160, 50, 0.12, 0.7 * k, 'sine', dest);
        break;
      case 'shotgun':
        this.noiseHit(t, 0.45, 1500, 1.0 * k, 'lowpass', dest);
        this.tone(t, 110, 38, 0.3, 0.9 * k, 'sine', dest);
        break;
      case 'sniper':
        this.noiseHit(t, 0.9, 1100, 1.0 * k, 'lowpass', dest);
        this.noiseHit(t, 0.08, 6000, 0.5 * k, 'highpass', dest);
        this.tone(t, 90, 30, 0.6, 1.0 * k, 'sine', dest);
        break;
      default:
        this.noiseHit(t, 0.12, 3200, 0.6 * k, 'lowpass', dest);
        this.tone(t, 220, 70, 0.08, 0.5 * k, 'sine', dest);
    }
  }

  play(s: Sound): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const t = c.currentTime;
    const d = this.sfx;
    switch (s) {
      case 'ar': case 'shotgun': case 'sniper': case 'pistol': this.gun(t, s, d); break;
      case 'hit': this.tone(t, 1900, 1700, 0.05, 0.18, 'square', d); break;
      case 'headshot':
        this.tone(t, 2600, 2400, 0.06, 0.2, 'square', d);
        this.tone(t + 0.03, 3400, 3200, 0.08, 0.14, 'sine', d);
        break;
      case 'kill': this.tone(t, 900, 1300, 0.12, 0.16, 'triangle', d); break;
      case 'reload':
        this.noiseHit(t, 0.05, 3000, 0.3, 'bandpass', d, 4);
        this.noiseHit(t + 0.35, 0.06, 2200, 0.35, 'bandpass', d, 4);
        break;
      case 'reloaded': this.noiseHit(t, 0.07, 1800, 0.45, 'bandpass', d, 5); break;
      case 'empty': this.noiseHit(t, 0.03, 4000, 0.3, 'bandpass', d, 6); break;
      case 'switch': this.noiseHit(t, 0.08, 2500, 0.25, 'bandpass', d, 3); break;
      case 'step': this.noiseHit(t, 0.07, 500 + Math.random() * 200, 0.12, 'lowpass', d); break;
      case 'jump': this.noiseHit(t, 0.08, 700, 0.1, 'lowpass', d); break;
      case 'land': this.noiseHit(t, 0.14, 400, 0.3, 'lowpass', d); break;
      case 'hurt':
        this.tone(t, 140, 60, 0.18, 0.35, 'sawtooth', d);
        this.noiseHit(t, 0.12, 800, 0.3, 'lowpass', d);
        break;
      case 'wave':
        [0, 0.12, 0.24].forEach((dt, i) => this.tone(t + dt, 220 * [1, 1.26, 1.5][i], 220 * [1, 1.26, 1.5][i], 0.5, 0.12, 'sawtooth', d));
        break;
      case 'waveClear':
        [0, 0.1, 0.2, 0.3].forEach((dt, i) => this.tone(t + dt, 440 * [1, 1.25, 1.5, 2][i], 440 * [1, 1.25, 1.5, 2][i], 0.3, 0.1, 'triangle', d));
        break;
      case 'pickup': this.tone(t, 700, 1100, 0.1, 0.15, 'triangle', d); break;
      case 'throw': this.noiseHit(t, 0.15, 900, 0.15, 'bandpass', d, 2); break;
      case 'click': this.tone(t, 1000, 900, 0.04, 0.08, 'square', d); break;
      case 'heartbeat':
        this.tone(t, 62, 40, 0.14, 0.55, 'sine', d);
        this.tone(t + 0.17, 58, 38, 0.16, 0.4, 'sine', d);
        break;
      case 'mantle':
        this.noiseHit(t, 0.1, 900, 0.18, 'bandpass', d, 1.5);
        this.noiseHit(t + 0.12, 0.12, 500, 0.22, 'lowpass', d);
        break;
    }
  }

  /**
   * Som no mundo com posição: `dist` em metros e `pan` (-1 esquerda, 1 direita) em relação
   * para onde o jogador olha. Disparos longe ficam abafados e baixos.
   */
  playAt(kind: 'enemyShot' | 'explosion' | 'impact', dist: number, pan: number): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const t = c.currentTime;
    const p = c.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = Math.max(500, 9000 - dist * 160);
    p.connect(f).connect(this.sfx);
    const k = Math.min(1, 6 / Math.max(6, dist)) ** 0.8;
    if (kind === 'enemyShot') this.gun(t, 'ar', p, 0.55 * k);
    else if (kind === 'explosion') {
      this.noiseHit(t, 1.4, 600, 1.4 * Math.max(0.25, k), 'lowpass', p);
      this.tone(t, 70, 25, 0.9, 1.2 * Math.max(0.25, k), 'sine', p);
      this.noiseHit(t + 0.05, 0.6, 3000, 0.3 * k, 'highpass', p);
    } else this.noiseHit(t, 0.06, 2600, 0.2 * k, 'bandpass', p, 2);
  }
}
