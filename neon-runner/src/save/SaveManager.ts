export type QualitySetting = 'auto' | 'high' | 'medium' | 'low';

export interface Settings {
  quality: QualitySetting;
  sfx: boolean;
  music: boolean;
  haptics: boolean;
  showFps: boolean;
}

export interface SaveData {
  version: 1;
  bestScore: number;
  bestDistance: number;
  totalCredits: number;
  gamesPlayed: number;
  settings: Settings;
}

export interface RunResult {
  score: number;
  distance: number;
  credits: number;
}

export interface RecordOutcome {
  newBestScore: boolean;
  newBestDistance: boolean;
}

export const SAVE_KEY = 'neon-runner/save';

export const defaultSave = (): SaveData => ({
  version: 1,
  bestScore: 0,
  bestDistance: 0,
  totalCredits: 0,
  gamesPlayed: 0,
  settings: { quality: 'auto', sfx: true, music: true, haptics: true, showFps: false },
});

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);

/** Lê qualquer coisa (dados corrompidos, versões antigas) e devolve um SaveData válido. */
export function sanitize(raw: unknown): SaveData {
  const d = defaultSave();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;
  const s = (r.settings && typeof r.settings === 'object' ? r.settings : {}) as Record<string, unknown>;
  const q = s.quality;
  return {
    version: 1,
    bestScore: Math.floor(num(r.bestScore)),
    bestDistance: Math.floor(num(r.bestDistance)),
    totalCredits: Math.floor(num(r.totalCredits)),
    gamesPlayed: Math.floor(num(r.gamesPlayed)),
    settings: {
      quality: q === 'high' || q === 'medium' || q === 'low' || q === 'auto' ? q : d.settings.quality,
      sfx: bool(s.sfx, d.settings.sfx),
      music: bool(s.music, d.settings.music),
      haptics: bool(s.haptics, d.settings.haptics),
      showFps: bool(s.showFps, d.settings.showFps),
    },
  };
}

/**
 * Persistência local tolerante a falhas: se o localStorage não existir ou lançar exceções
 * (modo privado, iframes com sandbox), o jogo continua com os dados em memória.
 */
export class SaveManager {
  data: SaveData;
  private storage: Storage | null;

  constructor(storage?: Storage | null) {
    this.storage = storage === undefined ? SaveManager.defaultStorage() : storage;
    this.data = this.load();
  }

  private static defaultStorage(): Storage | null {
    try {
      return typeof localStorage !== 'undefined' ? localStorage : null;
    } catch {
      return null;
    }
  }

  load(): SaveData {
    try {
      const txt = this.storage?.getItem(SAVE_KEY);
      return txt ? sanitize(JSON.parse(txt)) : defaultSave();
    } catch {
      return defaultSave();
    }
  }

  save(): boolean {
    try {
      this.storage?.setItem(SAVE_KEY, JSON.stringify(this.data));
      return !!this.storage;
    } catch {
      return false;
    }
  }

  get settings(): Settings {
    return this.data.settings;
  }

  updateSettings(patch: Partial<Settings>): void {
    this.data.settings = { ...this.data.settings, ...patch };
    this.save();
  }

  recordRun(run: RunResult): RecordOutcome {
    const d = this.data;
    const score = Math.floor(run.score);
    const dist = Math.floor(run.distance);
    const out: RecordOutcome = { newBestScore: score > d.bestScore, newBestDistance: dist > d.bestDistance };
    if (out.newBestScore) d.bestScore = score;
    if (out.newBestDistance) d.bestDistance = dist;
    d.totalCredits += Math.floor(run.credits);
    d.gamesPlayed++;
    this.save();
    return out;
  }

  resetRecords(): void {
    const settings = this.data.settings;
    this.data = { ...defaultSave(), settings };
    this.save();
  }
}
