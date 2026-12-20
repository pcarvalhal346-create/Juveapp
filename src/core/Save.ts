import type { Quality } from '../render/Renderer';

export interface Settings {
  sens: number;
  touchSens: number;
  fov: number;
  volume: number;
  quality: Quality;
  invertY: boolean;
  showFps: boolean;
  haptics: boolean;
  aimAssist: boolean;
  dynRes: boolean;
}

export interface SaveData {
  best: number;
  bestWave: number;
  games: number;
  settings: Settings;
}

const KEY = 'voxel-ops-v1';

export const defaultSettings = (touch: boolean): Settings => ({
  sens: 1, touchSens: 1, fov: 90, volume: 0.8, quality: touch ? 'medium' : 'high',
  invertY: false, showFps: false, haptics: true, aimAssist: true, dynRes: true,
});

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

/** Guarda recordes e definições no localStorage, sempre validando o que vem de lá. */
export class Save {
  data: SaveData;

  constructor(touch: boolean) {
    const d = defaultSettings(touch);
    let raw: Record<string, unknown> = {};
    try { raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { raw = {}; }
    const s = (typeof raw.settings === 'object' && raw.settings ? raw.settings : {}) as Record<string, unknown>;
    const q = s.quality;
    this.data = {
      best: Math.floor(num(raw.best, 0, 1e9, 0)),
      bestWave: Math.floor(num(raw.bestWave, 0, 9999, 0)),
      games: Math.floor(num(raw.games, 0, 1e9, 0)),
      settings: {
        sens: num(s.sens, 0.2, 3, d.sens),
        touchSens: num(s.touchSens, 0.2, 3, d.touchSens),
        fov: num(s.fov, 70, 110, d.fov),
        volume: num(s.volume, 0, 1, d.volume),
        quality: q === 'high' || q === 'medium' || q === 'low' ? q : d.quality,
        invertY: bool(s.invertY, d.invertY),
        showFps: bool(s.showFps, d.showFps),
        haptics: bool(s.haptics, d.haptics),
        aimAssist: bool(s.aimAssist, d.aimAssist),
        dynRes: bool(s.dynRes, d.dynRes),
      },
    };
  }

  get settings(): Settings { return this.data.settings; }

  write(): void {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* modo privado */ }
  }

  /** Regista o fim de uma partida; devolve true se for recorde. */
  record(score: number, wave: number): boolean {
    const rec = score > this.data.best;
    this.data.best = Math.max(this.data.best, score);
    this.data.bestWave = Math.max(this.data.bestWave, wave);
    this.data.games++;
    this.write();
    return rec;
  }
}
