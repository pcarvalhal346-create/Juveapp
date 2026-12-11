import { DIFFICULTY, SPEED } from '../config';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Velocidade de corrida (m/s) em função da distância percorrida. Monótona crescente. */
export function speedAt(distance: number): number {
  const d = Math.max(0, distance);
  return SPEED.start + (SPEED.max - SPEED.start) * (1 - Math.exp(-d / SPEED.rampDistance));
}

/** Dificuldade 0..1 em função da distância (ease-in-out suave). */
export function difficultyAt(distance: number): number {
  const t = clamp01(distance / DIFFICULTY.fullAt);
  return t * t * (3 - 2 * t);
}

/** Tempo de reação garantido entre desafios. */
export function reactTimeAt(difficulty: number): number {
  const d = clamp01(difficulty);
  return DIFFICULTY.reactTimeStart + (DIFFICULTY.reactTimeEnd - DIFFICULTY.reactTimeStart) * d;
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
