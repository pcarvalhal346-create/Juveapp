import { Random } from '../core/Random';

/** Resumo de uma partida terminada: alimenta missões, conquistas e estatísticas totais. */
export interface RunStats {
  distance: number;
  score: number;
  credits: number;
  jumps: number;
  doubleJumps: number;
  slides: number;
  dashes: number;
  drones: number;
  wallRuns: number;
  powerUps: number;
  crumbles: number;
  maxCombo: number;
  daily: boolean;
}

export type StatKey = Exclude<keyof RunStats, 'daily'>;

export interface Lifetime {
  runs: number;
  distance: number;
  credits: number;
  jumps: number;
  slides: number;
  dashes: number;
  drones: number;
  wallRuns: number;
  powerUps: number;
  dailies: number;
  purchases: number;
}

export const emptyLifetime = (): Lifetime => ({
  runs: 0, distance: 0, credits: 0, jumps: 0, slides: 0, dashes: 0, drones: 0, wallRuns: 0, powerUps: 0, dailies: 0, purchases: 0,
});

/** Modelo de missão. `scope: 'run'` = numa só partida (máximo); `'total'` = acumulado. */
interface MissionTemplate {
  id: string;
  stat: StatKey;
  scope: 'run' | 'total';
  base: number;
  step: number;
  text: (n: number) => string;
}

export const MISSION_TEMPLATES: readonly MissionTemplate[] = [
  { id: 'run-dist', stat: 'distance', scope: 'run', base: 500, step: 250, text: (n) => `Corre ${n} m numa partida` },
  { id: 'tot-dist', stat: 'distance', scope: 'total', base: 2000, step: 1000, text: (n) => `Corre ${n} m no total` },
  { id: 'run-cred', stat: 'credits', scope: 'run', base: 30, step: 15, text: (n) => `Apanha ${n} créditos numa partida` },
  { id: 'tot-cred', stat: 'credits', scope: 'total', base: 150, step: 75, text: (n) => `Apanha ${n} créditos no total` },
  { id: 'tot-jump', stat: 'jumps', scope: 'total', base: 60, step: 30, text: (n) => `Salta ${n} vezes` },
  { id: 'run-dbl', stat: 'doubleJumps', scope: 'run', base: 8, step: 4, text: (n) => `Faz ${n} saltos duplos numa partida` },
  { id: 'tot-slide', stat: 'slides', scope: 'total', base: 30, step: 15, text: (n) => `Desliza ${n} vezes` },
  { id: 'tot-drone', stat: 'drones', scope: 'total', base: 5, step: 3, text: (n) => `Destrói ${n} drones com o dash` },
  { id: 'tot-wall', stat: 'wallRuns', scope: 'total', base: 4, step: 3, text: (n) => `Corre ${n} vezes pela parede` },
  { id: 'tot-power', stat: 'powerUps', scope: 'total', base: 3, step: 2, text: (n) => `Apanha ${n} power-ups` },
  { id: 'run-combo', stat: 'maxCombo', scope: 'run', base: 20, step: 10, text: (n) => `Faz um combo de ${n} créditos` },
  { id: 'run-score', stat: 'score', scope: 'run', base: 1500, step: 1000, text: (n) => `Faz ${n} pontos numa partida` },
];

export interface Mission {
  template: string;
  target: number;
  progress: number;
  reward: number;
  done: boolean;
}

export interface MissionState {
  level: number;
  counter: number;
  active: Mission[];
}

export interface Achievement {
  id: string;
  name: string;
  desc: string;
  reward: number;
  check: (l: Lifetime, best: { distance: number; score: number }, run: RunStats | null) => boolean;
}

export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: 'first-run', name: 'Primeiro sinal', desc: 'Termina a primeira partida', reward: 25, check: (l) => l.runs >= 1 },
  { id: 'km1', name: 'Quilómetro zero', desc: 'Chega aos 1000 m', reward: 100, check: (_l, b) => b.distance >= 1000 },
  { id: 'km3', name: 'Fora da grelha', desc: 'Chega aos 3000 m', reward: 300, check: (_l, b) => b.distance >= 3000 },
  { id: 'km5', name: 'Lenda do neon', desc: 'Chega aos 5000 m', reward: 600, check: (_l, b) => b.distance >= 5000 },
  { id: 'score10k', name: 'Cinco dígitos', desc: 'Faz 10 000 pontos', reward: 300, check: (_l, b) => b.score >= 10000 },
  { id: 'rich', name: 'Carteira cheia', desc: 'Apanha 1000 créditos no total', reward: 200, check: (l) => l.credits >= 1000 },
  { id: 'hunter', name: 'Caçador de drones', desc: 'Destrói 50 drones', reward: 250, check: (l) => l.drones >= 50 },
  { id: 'wall', name: 'Gravidade opcional', desc: '25 corridas pela parede', reward: 200, check: (l) => l.wallRuns >= 25 },
  { id: 'nodash', name: 'Mãos limpas', desc: '1000 m numa partida sem dash', reward: 250, check: (_l, _b, r) => !!r && r.distance >= 1000 && r.dashes === 0 },
  { id: 'combo', name: 'Em chamas', desc: 'Combo de 50 créditos', reward: 200, check: (_l, _b, r) => !!r && r.maxCombo >= 50 },
  { id: 'daily7', name: 'Rotina', desc: 'Joga 7 desafios diários', reward: 300, check: (l) => l.dailies >= 7 },
  { id: 'shopper', name: 'Estilo próprio', desc: 'Compra algo na loja', reward: 50, check: (l) => l.purchases >= 1 },
  { id: 'veteran', name: 'Veterano', desc: 'Joga 50 partidas', reward: 400, check: (l) => l.runs >= 50 },
];

export const MISSION_SLOTS = 3;

/** Escolhe uma nova missão (determinística: nível + contador), sem repetir as ativas. */
export function rollMission(state: MissionState, exclude?: string): Mission {
  const rng = new Random(0x9e3779b1 ^ (state.counter * 2654435761) ^ state.level);
  state.counter++;
  const taken = new Set(state.active.map((m) => m.template));
  if (exclude) taken.add(exclude);
  const pool = MISSION_TEMPLATES.filter((t) => !taken.has(t.id));
  const t = pool[rng.int(0, pool.length - 1)];
  const target = t.base + t.step * state.level;
  return { template: t.id, target, progress: 0, reward: 40 + 20 * state.level, done: false };
}

export function newMissionState(): MissionState {
  const s: MissionState = { level: 0, counter: 0, active: [] };
  while (s.active.length < MISSION_SLOTS) s.active.push(rollMission(s));
  return s;
}

export function missionText(m: Mission): string {
  const t = MISSION_TEMPLATES.find((x) => x.id === m.template);
  return t ? t.text(m.target) : m.template;
}

export function templateOf(m: Mission): MissionTemplate | undefined {
  return MISSION_TEMPLATES.find((x) => x.id === m.template);
}

export interface ProgressOutcome {
  completed: { text: string; reward: number }[];
  unlocked: Achievement[];
  reward: number;
}

/**
 * Aplica uma partida: estatísticas totais, missões (substitui as cumpridas e sobe de nível
 * quando as três de um nível acabam) e conquistas. Devolve as recompensas ganhas.
 */
export function applyRun(
  run: RunStats,
  lifetime: Lifetime,
  missions: MissionState,
  achievements: string[],
  best: { distance: number; score: number },
): ProgressOutcome {
  lifetime.runs++;
  lifetime.distance += Math.floor(run.distance);
  lifetime.credits += run.credits;
  lifetime.jumps += run.jumps + run.doubleJumps;
  lifetime.slides += run.slides;
  lifetime.dashes += run.dashes;
  lifetime.drones += run.drones;
  lifetime.wallRuns += run.wallRuns;
  lifetime.powerUps += run.powerUps;
  if (run.daily) lifetime.dailies++;

  const out: ProgressOutcome = { completed: [], unlocked: [], reward: 0 };
  for (let i = 0; i < missions.active.length; i++) {
    const m = missions.active[i];
    const t = templateOf(m);
    if (!t || m.done) continue;
    const v = Math.floor(run[t.stat]);
    m.progress = t.scope === 'run' ? Math.max(m.progress, v) : m.progress + v;
    if (m.progress >= m.target) {
      m.progress = m.target;
      m.done = true;
      out.completed.push({ text: missionText(m), reward: m.reward });
      out.reward += m.reward;
    }
  }
  if (missions.active.every((m) => m.done)) missions.level++;
  for (let i = 0; i < missions.active.length; i++) {
    if (missions.active[i].done) {
      const rest = missions.active.filter((_, j) => j !== i);
      const tmp: MissionState = { ...missions, active: rest };
      const m = rollMission(tmp, missions.active[i].template);
      missions.counter = tmp.counter;
      missions.active[i] = m;
    }
  }
  out.reward += checkAchievements(lifetime, achievements, best, run, out.unlocked);
  return out;
}

/** Desbloqueia conquistas novas (também fora de partidas, ex.: compras). Devolve a recompensa. */
export function checkAchievements(
  lifetime: Lifetime,
  achievements: string[],
  best: { distance: number; score: number },
  run: RunStats | null,
  unlocked: Achievement[] = [],
): number {
  let reward = 0;
  for (const a of ACHIEVEMENTS) {
    if (achievements.includes(a.id)) continue;
    if (a.check(lifetime, best, run)) {
      achievements.push(a.id);
      unlocked.push(a);
      reward += a.reward;
    }
  }
  return reward;
}
