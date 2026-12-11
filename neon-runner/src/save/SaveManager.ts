import { insertLocal, type LocalEntry } from '../meta/Leaderboard';
import {
  ACHIEVEMENTS, MISSION_SLOTS, MISSION_TEMPLATES, applyRun, checkAchievements, emptyLifetime, newMissionState,
  type Lifetime, type MissionState, type ProgressOutcome, type RunStats,
} from '../meta/Progression';
import { DEFAULT_EQUIPPED, DEFAULT_OWNED, SHOP_ITEMS, buy, equip, type BuyResult, type Wardrobe } from '../meta/Shop';

export type QualitySetting = 'auto' | 'high' | 'medium' | 'low';

export interface Settings {
  quality: QualitySetting;
  sfx: boolean;
  music: boolean;
  haptics: boolean;
  showFps: boolean;
  /** Sem tremor de câmara nem flashes. */
  reduceMotion: boolean;
  highContrast: boolean;
  /** Botões de slide/dash à esquerda e zona de salto à direita. */
  leftHanded: boolean;
}

export interface GhostSave {
  seed: number;
  score: number;
  data: string;
}

export interface DailySave {
  key: string;
  best: number;
  attempts: number;
  ghost: GhostSave | null;
}

export interface SaveData {
  version: 2;
  bestScore: number;
  bestDistance: number;
  /** Créditos apanhados desde sempre (estatística). */
  totalCredits: number;
  gamesPlayed: number;
  /** Créditos disponíveis para gastar na loja. */
  wallet: number;
  owned: string[];
  equipped: { suit: string; trail: string };
  lifetime: Lifetime;
  missions: MissionState;
  achievements: string[];
  daily: DailySave;
  /** Fantasma da melhor partida de sempre (com a semente dela). */
  bestGhost: GhostSave | null;
  local: LocalEntry[];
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

export interface FullRun {
  stats: RunStats;
  seed: number;
  dailyKey: string | null;
  ghost: string | null;
  date: string;
}

export interface FullOutcome extends RecordOutcome {
  progress: ProgressOutcome;
  /** Créditos ganhos: apanhados + recompensas. */
  earned: number;
  newDailyBest: boolean;
  localRank: number;
}

export const SAVE_KEY = 'neon-runner/save';

const defaultSettings = (): Settings => ({
  quality: 'auto', sfx: true, music: true, haptics: true, showFps: false, reduceMotion: false, highContrast: false, leftHanded: false,
});

export const defaultSave = (): SaveData => ({
  version: 2,
  bestScore: 0,
  bestDistance: 0,
  totalCredits: 0,
  gamesPlayed: 0,
  wallet: 0,
  owned: [...DEFAULT_OWNED],
  equipped: { ...DEFAULT_EQUIPPED },
  lifetime: emptyLifetime(),
  missions: newMissionState(),
  achievements: [],
  daily: { key: '', best: 0, attempts: 0, ghost: null },
  bestGhost: null,
  local: [],
  settings: defaultSettings(),
});

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const int = (v: unknown) => Math.floor(num(v));
const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);
const ITEM_IDS = new Set(SHOP_ITEMS.map((i) => i.id));
const ACH_IDS = new Set(ACHIEVEMENTS.map((a) => a.id));
const TEMPLATE_IDS = new Set(MISSION_TEMPLATES.map((t) => t.id));

function ghost(v: unknown): GhostSave | null {
  const g = obj(v);
  if (typeof g.data !== 'string' || !/^[A-Za-z0-9+/=]*$/.test(g.data) || g.data.length > 70000) return null;
  return { seed: int(g.seed) >>> 0 || 1, score: int(g.score), data: g.data };
}

function missions(v: unknown): MissionState {
  const m = obj(v);
  const active = Array.isArray(m.active) ? m.active.map(obj).filter((x) => TEMPLATE_IDS.has(str(x.template))) : [];
  if (active.length !== MISSION_SLOTS) return newMissionState();
  return {
    level: int(m.level),
    counter: int(m.counter),
    active: active.map((x) => ({ template: str(x.template), target: Math.max(1, int(x.target)), progress: int(x.progress), reward: int(x.reward), done: x.done === true })),
  };
}

/** Lê qualquer coisa (dados corrompidos, v1, v2) e devolve um SaveData v2 válido. */
export function sanitize(raw: unknown): SaveData {
  const d = defaultSave();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;
  const s = obj(r.settings);
  const q = s.quality;
  const v1 = r.version !== 2;
  const totalCredits = int(r.totalCredits);
  const owned = Array.isArray(r.owned) ? [...new Set(r.owned.filter((x): x is string => typeof x === 'string' && ITEM_IDS.has(x)))] : [];
  for (const id of DEFAULT_OWNED) if (!owned.includes(id)) owned.push(id);
  const eq = obj(r.equipped);
  const lt = obj(r.lifetime);
  const lifetime = emptyLifetime();
  for (const k of Object.keys(lifetime) as (keyof Lifetime)[]) lifetime[k] = int(lt[k]);
  if (v1) { lifetime.runs = int(r.gamesPlayed); lifetime.credits = totalCredits; lifetime.distance = int(r.bestDistance); }
  const dl = obj(r.daily);
  const local = Array.isArray(r.local)
    ? r.local.map(obj).map((e) => ({ score: int(e.score), distance: int(e.distance), date: str(e.date).slice(0, 10), daily: e.daily === true }))
      .sort((a, b) => b.score - a.score).slice(0, 10)
    : [];
  return {
    version: 2,
    bestScore: int(r.bestScore),
    bestDistance: int(r.bestDistance),
    totalCredits,
    gamesPlayed: int(r.gamesPlayed),
    // Migração v1 → v2: os créditos acumulados passam a ser a carteira
    wallet: v1 ? totalCredits : int(r.wallet),
    owned,
    equipped: {
      suit: owned.includes(str(eq.suit)) && str(eq.suit).startsWith('suit-') ? str(eq.suit) : DEFAULT_EQUIPPED.suit,
      trail: owned.includes(str(eq.trail)) && str(eq.trail).startsWith('trail-') ? str(eq.trail) : DEFAULT_EQUIPPED.trail,
    },
    lifetime,
    missions: missions(r.missions),
    achievements: Array.isArray(r.achievements) ? [...new Set(r.achievements.filter((x): x is string => typeof x === 'string' && ACH_IDS.has(x)))] : [],
    daily: { key: str(dl.key).slice(0, 10), best: int(dl.best), attempts: int(dl.attempts), ghost: ghost(dl.ghost) },
    bestGhost: ghost(r.bestGhost),
    local,
    settings: {
      quality: q === 'high' || q === 'medium' || q === 'low' || q === 'auto' ? q : d.settings.quality,
      sfx: bool(s.sfx, d.settings.sfx),
      music: bool(s.music, d.settings.music),
      haptics: bool(s.haptics, d.settings.haptics),
      showFps: bool(s.showFps, d.settings.showFps),
      reduceMotion: bool(s.reduceMotion, d.settings.reduceMotion),
      highContrast: bool(s.highContrast, d.settings.highContrast),
      leftHanded: bool(s.leftHanded, d.settings.leftHanded),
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

  /** Registo simples (só recordes e créditos). */
  recordRun(run: RunResult): RecordOutcome {
    const d = this.data;
    const score = Math.floor(run.score);
    const dist = Math.floor(run.distance);
    const out: RecordOutcome = { newBestScore: score > d.bestScore, newBestDistance: dist > d.bestDistance };
    if (out.newBestScore) d.bestScore = score;
    if (out.newBestDistance) d.bestDistance = dist;
    const c = Math.floor(run.credits);
    d.totalCredits += c;
    d.wallet += c;
    d.gamesPlayed++;
    this.save();
    return out;
  }

  /** Registo completo de uma partida: recordes, carteira, missões, conquistas, diário, fantasma, top local. */
  recordFullRun(run: FullRun): FullOutcome {
    const d = this.data;
    const st = run.stats;
    const base = this.recordRunNoSave({ score: st.score, distance: st.distance, credits: st.credits });
    const score = Math.floor(st.score);
    if (base.newBestScore && run.ghost) d.bestGhost = { seed: run.seed, score, data: run.ghost };
    let newDailyBest = false;
    if (run.dailyKey) {
      if (d.daily.key !== run.dailyKey) d.daily = { key: run.dailyKey, best: 0, attempts: 0, ghost: null };
      d.daily.attempts++;
      if (score > d.daily.best) {
        newDailyBest = true;
        d.daily.best = score;
        if (run.ghost) d.daily.ghost = { seed: run.seed, score, data: run.ghost };
      }
    }
    const progress = applyRun(st, d.lifetime, d.missions, d.achievements, { distance: d.bestDistance, score: d.bestScore });
    d.wallet += progress.reward;
    const localRank = insertLocal(d.local, { score, distance: Math.floor(st.distance), date: run.date, daily: !!run.dailyKey });
    this.save();
    return { ...base, progress, earned: Math.floor(st.credits) + progress.reward, newDailyBest, localRank };
  }

  private recordRunNoSave(run: RunResult): RecordOutcome {
    const st = this.storage;
    this.storage = null;
    try {
      return this.recordRun(run);
    } finally {
      this.storage = st;
    }
  }

  get wardrobe(): Wardrobe {
    return this.data;
  }

  buy(id: string): { result: BuyResult; bonus: number } {
    const result = buy(this.data, id);
    let bonus = 0;
    if (result === 'ok') {
      this.data.lifetime.purchases++;
      bonus = checkAchievements(this.data.lifetime, this.data.achievements, { distance: this.data.bestDistance, score: this.data.bestScore }, null);
      this.data.wallet += bonus;
      this.save();
    }
    return { result, bonus };
  }

  equip(id: string): boolean {
    const ok = equip(this.data, id);
    if (ok) this.save();
    return ok;
  }

  /** Apaga recordes e progresso; mantém as definições. */
  resetRecords(): void {
    const settings = this.data.settings;
    this.data = { ...defaultSave(), settings };
    this.save();
  }
}
