/**
 * Áudio 100% sintetizado (WebAudio): efeitos e uma faixa synthwave procedural.
 * O AudioContext só é criado/retomado num gesto do utilizador (exigência do iOS/Chrome).
 */
export type Sfx = 'jump' | 'doubleJump' | 'land' | 'slide' | 'dash' | 'dashReady' | 'credit' | 'drone' | 'death' | 'milestone' | 'click'
  | 'powerUp' | 'shieldBreak' | 'wallRun' | 'crumble' | 'buy';

const NOTE = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

// Progressão Am – F – C – G (raízes MIDI do baixo)
const ROOTS = [45, 41, 48, 43];
const ARP = [0, 7, 12, 15, 12, 7, 3, 7];

export class AudioManager {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private musicFilter!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private sfxOn = true;
  private musicOn = true;
  private musicPlaying = false;
  private nextNoteTime = 0;
  private step = 0;
  private tempo = 112;
  private intensity = 0;
  private lastCredit = 0;

  /** Chamar em qualquer gesto do utilizador. */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      try {
        this.ctx = new Ctor({ latencyHint: 'interactive' });
      } catch {
        return;
      }
      const c = this.ctx;
      this.master = c.createGain();
      this.master.gain.value = 0.8;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      this.master.connect(comp).connect(c.destination);
      this.sfxBus = c.createGain();
      this.sfxBus.gain.value = this.sfxOn ? 0.55 : 0;
      this.sfxBus.connect(this.master);
      this.musicFilter = c.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 900;
      this.musicBus = c.createGain();
      this.musicBus.gain.value = this.musicOn ? 0.32 : 0;
      this.musicFilter.connect(this.musicBus).connect(this.master);
      const len = c.sampleRate;
      this.noise = c.createBuffer(1, len, c.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => undefined);
  }

  setSfx(on: boolean): void {
    this.sfxOn = on;
    if (this.ctx) this.sfxBus.gain.setTargetAtTime(on ? 0.55 : 0, this.ctx.currentTime, 0.02);
  }

  setMusic(on: boolean): void {
    this.musicOn = on;
    if (this.ctx) this.musicBus.gain.setTargetAtTime(on ? 0.32 : 0, this.ctx.currentTime, 0.05);
  }

  /** Suspende o contexto (app em segundo plano) para poupar bateria. */
  suspend(): void {
    this.ctx?.suspend().catch(() => undefined);
  }

  resume(): void {
    if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => undefined);
  }

  // ------------------------------------------------------------- música

  startMusic(): void {
    if (!this.ctx) return;
    if (!this.musicPlaying) {
      this.musicPlaying = true;
      this.nextNoteTime = this.ctx.currentTime + 0.05;
      this.step = 0;
    }
  }

  stopMusic(): void {
    this.musicPlaying = false;
  }

  /** Abafar (pausa/menu) ou abrir o filtro (jogo). 0..1 */
  setMusicMood(open: number): void {
    if (!this.ctx) return;
    this.musicFilter.frequency.setTargetAtTime(500 + open * 5500, this.ctx.currentTime, 0.15);
  }

  /** 0..1 — acelera ligeiramente e acrescenta camadas com a dificuldade. */
  setIntensity(v: number): void {
    this.intensity = v;
    this.tempo = 112 + v * 16;
  }

  /** Agenda as notas dos próximos ~120 ms (chamado em cada frame). */
  update(): void {
    const c = this.ctx;
    if (!c || !this.musicPlaying || c.state !== 'running') return;
    const stepDur = 60 / this.tempo / 4;
    if (this.nextNoteTime < c.currentTime - 0.2) this.nextNoteTime = c.currentTime + 0.02;
    while (this.nextNoteTime < c.currentTime + 0.12) {
      this.playStep(this.step, this.nextNoteTime, stepDur);
      this.nextNoteTime += stepDur;
      this.step = (this.step + 1) % 64;
    }
  }

  private playStep(s: number, t: number, dur: number): void {
    const bar = Math.floor(s / 16);
    const i = s % 16;
    const root = ROOTS[bar];
    // Bombo em 4/4
    if (i % 4 === 0) this.kick(t);
    // Tarola nos tempos 2 e 4
    if (i === 4 || i === 12) this.noiseHit(t, 0.12, 1800, 0.35, 'bandpass');
    // Hi-hat
    if (i % 2 === 1) this.noiseHit(t, 0.03, 7000, 0.12, 'highpass');
    // Baixo em colcheias com oitava
    if (i % 2 === 0) this.tone(t, NOTE(root + (i % 4 === 2 ? 12 : 0)), dur * 1.8, 'sawtooth', 0.22, 600);
    // Arpejo
    if (this.intensity > 0.08 || s >= 32) {
      const n = root + 24 + ARP[i % 8];
      this.tone(t, NOTE(n), dur * 0.9, 'square', 0.05 + this.intensity * 0.04, 2400);
    }
    // Pad nas mudanças de acorde
    if (i === 0) {
      for (const off of [12, 15, 19]) this.tone(t, NOTE(root + off), dur * 15, 'triangle', 0.05, 1500);
    }
  }

  private kick(t: number): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    g.gain.setValueAtTime(0.7, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(g).connect(this.musicFilter);
    o.start(t);
    o.stop(t + 0.2);
  }

  private tone(t: number, freq: number, dur: number, type: OscillatorType, vol: number, cutoff: number, bus?: AudioNode): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    const f = c.createBiquadFilter();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(bus ?? this.musicFilter);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noiseHit(t: number, dur: number, freq: number, vol: number, type: BiquadFilterType, bus?: AudioNode): void {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(bus ?? this.musicFilter);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  private sweep(t: number, f0: number, f1: number, dur: number, type: OscillatorType, vol: number): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  // ------------------------------------------------------------- efeitos

  play(name: Sfx, param = 1): void {
    const c = this.ctx;
    if (!c || !this.sfxOn || c.state !== 'running') return;
    const t = c.currentTime;
    switch (name) {
      case 'jump': this.sweep(t, 260, 620, 0.13, 'square', 0.18); break;
      case 'doubleJump':
        this.sweep(t, 420, 980, 0.12, 'square', 0.16);
        this.sweep(t + 0.04, 630, 1400, 0.1, 'triangle', 0.12);
        break;
      case 'land': this.noiseHit(t, 0.08, 500 + param * 30, 0.25, 'lowpass', this.sfxBus); break;
      case 'slide': this.noiseHit(t, 0.32, 2400, 0.22, 'bandpass', this.sfxBus); break;
      case 'dash':
        this.sweep(t, 900, 160, 0.28, 'sawtooth', 0.16);
        this.noiseHit(t, 0.3, 3200, 0.3, 'bandpass', this.sfxBus);
        break;
      case 'dashReady': this.tone(t, 1320, 0.09, 'sine', 0.08, 6000, this.sfxBus); break;
      case 'credit': {
        // Tom sobe em créditos seguidos (sensação de combo)
        const recent = t - this.lastCredit < 0.35;
        this.lastCredit = t;
        const base = 1046 * Math.pow(2, (Math.min(param, 4) - 1) / 12) * (recent ? 1.122 : 1);
        this.tone(t, base, 0.09, 'sine', 0.14, 8000, this.sfxBus);
        this.tone(t + 0.05, base * 1.5, 0.12, 'sine', 0.1, 8000, this.sfxBus);
        break;
      }
      case 'drone':
        this.noiseHit(t, 0.35, 900, 0.5, 'lowpass', this.sfxBus);
        this.sweep(t, 300, 50, 0.3, 'square', 0.2);
        break;
      case 'death':
        this.sweep(t, 420, 38, 0.9, 'sawtooth', 0.3);
        this.noiseHit(t, 0.6, 700, 0.5, 'lowpass', this.sfxBus);
        break;
      case 'milestone':
        [0, 4, 7, 12].forEach((n, i) => this.tone(t + i * 0.07, NOTE(72 + n), 0.18, 'square', 0.09, 5000, this.sfxBus));
        break;
      case 'click': this.tone(t, 880, 0.05, 'square', 0.06, 4000, this.sfxBus); break;
      case 'powerUp':
        [0, 7, 12, 19].forEach((n, i) => this.tone(t + i * 0.05, NOTE(76 + n), 0.14, 'triangle', 0.12, 7000, this.sfxBus));
        break;
      case 'shieldBreak':
        this.noiseHit(t, 0.4, 4200, 0.35, 'highpass', this.sfxBus);
        this.sweep(t, 1600, 300, 0.35, 'triangle', 0.16);
        break;
      case 'wallRun': this.noiseHit(t, 0.45, 5200, 0.16, 'bandpass', this.sfxBus); break;
      case 'crumble':
        this.noiseHit(t, 0.5, 300, 0.4, 'lowpass', this.sfxBus);
        this.sweep(t + 0.05, 140, 60, 0.4, 'square', 0.08);
        break;
      case 'buy':
        [0, 4, 7].forEach((n, i) => this.tone(t + i * 0.06, NOTE(79 + n), 0.12, 'sine', 0.14, 8000, this.sfxBus));
        break;
    }
  }
}
