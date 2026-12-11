import { PLAYER, SIM } from '../config';
import { integrateVertical } from './PhysicsSystem';

export interface JumpProfile {
  /** Distância horizontal desde a descolagem até voltar a `dh` a descer. 0 se `dh` for inalcançável. */
  range: number;
  /** Altura máxima atingida (relativa à descolagem). */
  apex: number;
}

const cache = new Map<string, JumpProfile>();

/**
 * Simula um salto completo (botão premido até ao topo) com a MESMA integração da física do jogo.
 * Com `double`, o segundo salto é feito no ponto mais alto do primeiro (alcance máximo prático).
 */
export function simulateJump(speed: number, dh: number, double = false): JumpProfile {
  const key = `${Math.round(speed * 100)}|${Math.round(dh * 100)}|${double ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const dt = SIM.dt;
  const s: { y: number; vy: number } = { y: 0, vy: PLAYER.jumpVelocity };
  let x = 0;
  let apex = 0;
  let usedDouble = !double;
  let result: JumpProfile = { range: 0, apex: 0 };
  for (let i = 0; i < 2000; i++) {
    if (!usedDouble && s.vy <= 0) {
      s.vy = PLAYER.doubleJumpVelocity;
      usedDouble = true;
    }
    x += speed * dt;
    integrateVertical(s, dt, true);
    if (s.y > apex) apex = s.y;
    if (s.vy < 0 && usedDouble && s.y <= dh) {
      result = { range: apex >= dh ? x : 0, apex };
      break;
    }
  }
  if (cache.size > 4000) cache.clear();
  cache.set(key, result);
  return result;
}

/** Altura máxima de um salto simples / duplo completo. */
export function maxJumpHeight(double = false): number {
  return simulateJump(10, -100, double).apex;
}

/** Pontos ao longo da trajetória de um salto completo (para alinhar créditos com o percurso). */
export function arcPoints(
  speed: number,
  startX: number,
  startY: number,
  count: number,
  double = false,
  out: { x: number; y: number }[] = [],
): { x: number; y: number }[] {
  const prof = simulateJump(speed, 0, double);
  const total = prof.range;
  const dt = SIM.dt;
  const s: { y: number; vy: number } = { y: 0, vy: PLAYER.jumpVelocity };
  let x = 0;
  let usedDouble = !double;
  let next = 1;
  out.length = 0;
  for (let i = 0; i < 2000 && out.length < count; i++) {
    if (!usedDouble && s.vy <= 0) {
      s.vy = PLAYER.doubleJumpVelocity;
      usedDouble = true;
    }
    x += speed * dt;
    integrateVertical(s, dt, true);
    const target = (total * next) / (count + 1);
    if (x >= target) {
      out.push({ x: startX + x, y: startY + s.y + 0.85 });
      next++;
    }
  }
  return out;
}
