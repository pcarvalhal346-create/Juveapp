import { PLAYER } from '../config';
import type { EventBus } from '../core/EventBus';
import { CollisionSystem } from './CollisionSystem';
import type { GameEvents, Platform, PlayerState } from './types';

/** Integra velocidade vertical (gravidade com queda mais rápida). Partilhado com o Reachability. */
export function integrateVertical(p: { vy: number; y: number }, dt: number, gravityOn: boolean): void {
  if (gravityOn) {
    const g = PLAYER.gravity * (p.vy < 0 ? PLAYER.fallGravityMultiplier : 1);
    p.vy -= g * dt;
    if (p.vy < -PLAYER.maxFallSpeed) p.vy = -PLAYER.maxFallSpeed;
  }
  p.y += p.vy * dt;
}

/**
 * Física do jogador: integração com passo fixo + resolução contra plataformas.
 * Morte por choque lateral ou queda abaixo de `killY`.
 */
export class PhysicsSystem {
  readonly collision = new CollisionSystem();

  constructor(private readonly events?: EventBus<GameEvents>) {}

  step(p: PlayerState, platforms: readonly Platform[], dt: number): void {
    if (!p.alive) return;
    p.prevX = p.x;
    p.prevY = p.y;

    p.x += p.vx * dt;
    const wasGrounded = p.grounded;
    integrateVertical(p, dt, !p.dashing && !(p.grounded && p.vy <= 0));

    // Se estava no chão, testa o apoio à mesma altura (detetar fim de plataforma)
    const res = this.collision.resolvePlatforms(p, platforms);

    if (res.contact === 'wall') {
      this.kill(p, 'wall');
      return;
    }

    if (res.contact === 'land' || res.contact === 'ground') {
      const impact = res.impact;
      p.y = res.top;
      p.vy = 0;
      if (!wasGrounded) {
        p.grounded = true;
        p.justLanded = true;
        p.jumpsUsed = 0;
        p.jumpHeld = false;
        p.airTime = 0;
        this.events?.emit('land', { x: p.x, y: p.y, impact });
      }
    } else if (wasGrounded) {
      // Saiu da plataforma sem saltar → começa a cair, com coyote time
      p.grounded = false;
      p.coyote = PLAYER.coyoteTime;
    }

    if (p.y < PLAYER.killY) this.kill(p, 'fall');
  }

  kill(p: PlayerState, reason: PlayerState['deathReason']): void {
    if (!p.alive) return;
    p.alive = false;
    p.deathReason = reason;
    p.dashing = false;
    this.events?.emit('death', { x: p.x, y: p.y, reason: reason ?? 'fall' });
  }
}
