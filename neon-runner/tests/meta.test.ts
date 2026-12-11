import { describe, expect, it } from 'vitest';
import { dailyKey, dailySeed } from '../src/meta/Daily';
import { GHOST_STEP, GhostPlayback, GhostRecorder, fromBase64, toBase64 } from '../src/meta/Ghost';
import { insertLocal, mergeOnline, rankOnline, type LocalEntry, type OnlineEntry } from '../src/meta/Leaderboard';
import { ACHIEVEMENTS, MISSION_SLOTS, applyRun, emptyLifetime, missionText, newMissionState, type RunStats } from '../src/meta/Progression';
import { DEFAULT_EQUIPPED, buy, equip, itemById, suitColors, type Wardrobe } from '../src/meta/Shop';
import { SAVE_KEY, SaveManager, sanitize } from '../src/save/SaveManager';

class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

const run = (o: Partial<RunStats> = {}): RunStats => ({
  distance: 0, score: 0, credits: 0, jumps: 0, doubleJumps: 0, slides: 0, dashes: 0, drones: 0, wallRuns: 0,
  powerUps: 0, crumbles: 0, maxCombo: 0, daily: false, ...o,
});

describe('Missões e conquistas', () => {
  it('há sempre 3 missões diferentes e são determinísticas', () => {
    const a = newMissionState();
    expect(a.active).toHaveLength(MISSION_SLOTS);
    expect(new Set(a.active.map((m) => m.template)).size).toBe(MISSION_SLOTS);
    expect(newMissionState()).toEqual(a);
    for (const m of a.active) expect(missionText(m)).toMatch(/\d/);
  });

  it('uma partida enorme cumpre todas, paga a recompensa e sobe de nível', () => {
    const ms = newMissionState();
    const ach: string[] = [];
    const lt = emptyLifetime();
    const big = run({ distance: 99999, score: 999999, credits: 9999, jumps: 9999, doubleJumps: 999, slides: 999, drones: 999, wallRuns: 999, powerUps: 999, maxCombo: 999 });
    const before = ms.active.map((m) => m.template);
    const out = applyRun(big, lt, ms, ach, { distance: 99999, score: 999999 });
    expect(out.completed).toHaveLength(3);
    expect(ms.level).toBe(1);
    expect(ms.active.every((m) => !m.done)).toBe(true);
    expect(ms.active.map((m) => m.template)).not.toEqual(before);
    expect(ach).toContain('km5');
    expect(out.reward).toBe(out.completed.reduce((s, c) => s + c.reward, 0) + out.unlocked.reduce((s, a) => s + a.reward, 0));
    expect(lt.runs).toBe(1);
  });

  it('missões "total" acumulam entre partidas; "run" guardam o máximo', () => {
    const ms = newMissionState();
    ms.active = [
      { template: 'tot-jump', target: 10, progress: 0, reward: 40, done: false },
      { template: 'run-dist', target: 500, progress: 0, reward: 40, done: false },
      { template: 'tot-slide', target: 100, progress: 0, reward: 40, done: false },
    ];
    const lt = emptyLifetime();
    applyRun(run({ jumps: 6, distance: 300 }), lt, ms, [], { distance: 300, score: 0 });
    expect(ms.active[0].progress).toBe(6);
    applyRun(run({ jumps: 6, distance: 200 }), lt, ms, [], { distance: 300, score: 0 });
    // a primeira foi cumprida e substituída; a de distância ficou com o máximo (300)
    expect(ms.active[0].template).not.toBe('tot-jump');
    expect(ms.active[1].progress).toBe(300);
  });

  it('conquistas de partida ("sem dash") só contam nessa partida', () => {
    const ach: string[] = [];
    applyRun(run({ distance: 1200, dashes: 1 }), emptyLifetime(), newMissionState(), ach, { distance: 1200, score: 0 });
    expect(ach).not.toContain('nodash');
    applyRun(run({ distance: 1200, dashes: 0 }), emptyLifetime(), newMissionState(), ach, { distance: 1200, score: 0 });
    expect(ach).toContain('nodash');
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
  });
});

describe('Loja', () => {
  const w = (): Wardrobe => ({ wallet: 500, owned: ['suit-runner', 'trail-cyan'], equipped: { ...DEFAULT_EQUIPPED } });

  it('compra desconta, equipa e não deixa comprar duas vezes nem sem fundos', () => {
    const x = w();
    expect(buy(x, 'suit-sunset')).toBe('ok');
    expect(x.wallet).toBe(500 - itemById('suit-sunset')!.price);
    expect(x.equipped.suit).toBe('suit-sunset');
    expect(suitColors(x).accent).toBe(itemById('suit-sunset')!.suit!.accent);
    expect(buy(x, 'suit-sunset')).toBe('owned');
    expect(buy(x, 'suit-gold')).toBe('funds');
    expect(buy(x, 'nope')).toBe('unknown');
  });

  it('só equipa o que se tem', () => {
    const x = w();
    expect(equip(x, 'trail-lime')).toBe(false);
    expect(equip(x, 'suit-runner')).toBe(true);
  });
});

describe('Desafio diário', () => {
  it('a mesma data dá a mesma semente; dias diferentes dão sementes diferentes', () => {
    const d = new Date(2026, 11, 11, 9);
    expect(dailyKey(d)).toBe('2026-12-11');
    expect(dailySeed('2026-12-11')).toBe(dailySeed(dailyKey(new Date(2026, 11, 11, 23))));
    const seeds = new Set(Array.from({ length: 60 }, (_, i) => dailySeed(dailyKey(new Date(2026, 0, 1 + i)))));
    expect(seeds.size).toBe(60);
  });
});

describe('Fantasma', () => {
  it('base64 ida e volta', () => {
    for (const n of [0, 1, 2, 3, 4, 5, 100]) {
      const b = Uint8Array.from({ length: n }, (_, i) => (i * 37) & 255);
      expect([...fromBase64(toBase64(b))]).toEqual([...b]);
    }
  });

  it('grava e reproduz com erro de 1-2 cm', () => {
    const rec = new GhostRecorder();
    rec.reset(0);
    const path = (s: number) => ({ x: s * 0.12, y: Math.max(0, Math.sin(s / 40) * 3) - (s > 3000 ? 2 : 0) });
    for (let s = 0; s <= 3600; s++) { const p = path(s); rec.sample(s, p.x, p.y, s % 100 < 50 ? 2 : 1); }
    expect(rec.length).toBe(3600 / GHOST_STEP + 1);
    const pb = new GhostPlayback(rec.encode());
    const out = { x: 0, y: 0, flags: 0 };
    for (const s of [0, 6, 600, 1203, 3000, 3600]) {
      const f = pb.at(s, out)!;
      expect(Math.abs(f.x - path(s).x)).toBeLessThan(0.03);
      expect(Math.abs(f.y - path(s).y)).toBeLessThan(0.2);
    }
    expect(pb.at(3700, out)).toBeNull();
  });
});

describe('Recordes', () => {
  it('top 10 local ordenado', () => {
    const l: LocalEntry[] = [];
    for (let i = 0; i < 15; i++) insertLocal(l, { score: (i * 7919) % 1000, distance: 1, date: '2026-12-11', daily: false });
    expect(l).toHaveLength(10);
    for (let i = 1; i < l.length; i++) expect(l[i - 1].score).toBeGreaterThanOrEqual(l[i].score);
    expect(insertLocal(l, { score: -1, distance: 0, date: '', daily: false })).toBe(-1);
    expect(insertLocal(l, { score: 5000, distance: 0, date: '', daily: false })).toBe(0);
  });

  it('o documento online só melhora e reinicia o diário num dia novo', () => {
    const a = mergeOnline(null, { score: 100, distance: 50, dailyKey: '2026-12-11' });
    expect(a).toMatchObject({ best: 100, distance: 50, dailyKey: '2026-12-11', dailyBest: 100 });
    const b = mergeOnline(a, { score: 40, distance: 80, dailyKey: '2026-12-11' });
    expect(b).toMatchObject({ best: 100, distance: 80, dailyBest: 100 });
    const c = mergeOnline(b, { score: 30, distance: 10, dailyKey: '2026-12-12' });
    expect(c).toMatchObject({ best: 100, dailyKey: '2026-12-12', dailyBest: 30 });
    const d = mergeOnline({ best: -5, dailyKey: 3 as never }, { score: 10, distance: 1, dailyKey: null });
    expect(d).toMatchObject({ best: 10, dailyKey: '', dailyBest: 0 });
  });

  it('ordena a tabela geral e a do dia', () => {
    const e = (id: string, best: number, dk: string, db: number): OnlineEntry => ({ id, name: id, best, distance: 0, dailyKey: dk, dailyBest: db, me: false });
    const list = [e('a', 10, 'k', 5), e('b', 30, 'x', 50), e('c', 20, 'k', 9)];
    expect(rankOnline(list, 'all', 'k').map((x) => x.id)).toEqual(['b', 'c', 'a']);
    expect(rankOnline(list, 'daily', 'k').map((x) => x.id)).toEqual(['c', 'a']);
  });
});

describe('SaveManager v2', () => {
  it('migra a v1: créditos acumulados passam a carteira, recordes mantêm-se', () => {
    const st = new MemoryStorage();
    st.setItem(SAVE_KEY, JSON.stringify({ version: 1, bestScore: 900, bestDistance: 700, totalCredits: 321, gamesPlayed: 4, settings: { quality: 'low', sfx: false } }));
    const s = new SaveManager(st);
    expect(s.data.version).toBe(2);
    expect(s.data.wallet).toBe(321);
    expect(s.data.bestScore).toBe(900);
    expect(s.data.lifetime.runs).toBe(4);
    expect(s.settings.quality).toBe('low');
    expect(s.settings.sfx).toBe(false);
    expect(s.settings.leftHanded).toBe(false);
    expect(s.data.owned).toContain('suit-runner');
  });

  it('rejeita itens, conquistas e fantasmas inválidos', () => {
    const d = sanitize({ version: 2, owned: ['suit-gold', 'hack', 3], equipped: { suit: 'suit-ronin', trail: 'x' }, achievements: ['km1', 'fake'], bestGhost: { seed: 1, score: 2, data: '<script>' } });
    expect(d.owned).toContain('suit-gold');
    expect(d.owned).not.toContain('hack');
    expect(d.equipped.suit).toBe('suit-runner'); // não tem o ronin
    expect(d.equipped.trail).toBe('trail-cyan');
    expect(d.achievements).toEqual(['km1']);
    expect(d.bestGhost).toBeNull();
  });

  it('partida completa: carteira, diário, fantasma, top local e compra', () => {
    const st = new MemoryStorage();
    const s = new SaveManager(st);
    const out = s.recordFullRun({ stats: run({ distance: 1100, score: 2000, credits: 300, daily: true }), seed: 42, dailyKey: '2026-12-11', ghost: 'AAAA', date: '2026-12-11' });
    expect(out.newBestScore).toBe(true);
    expect(out.newDailyBest).toBe(true);
    expect(out.localRank).toBe(0);
    expect(out.earned).toBe(300 + out.progress.reward);
    expect(s.data.wallet).toBe(out.earned);
    expect(s.data.bestGhost).toEqual({ seed: 42, score: 2000, data: 'AAAA' });
    expect(s.data.daily).toMatchObject({ key: '2026-12-11', best: 2000, attempts: 1 });
    const reloaded = new SaveManager(st);
    expect(reloaded.data.wallet).toBe(s.data.wallet);
    expect(reloaded.data.daily.ghost?.data).toBe('AAAA');
    const r = reloaded.buy('trail-magenta');
    expect(r.result).toBe('ok');
    expect(reloaded.data.achievements).toContain('shopper');
    expect(r.bonus).toBe(ACHIEVEMENTS.find((a) => a.id === 'shopper')!.reward);
  });
});
