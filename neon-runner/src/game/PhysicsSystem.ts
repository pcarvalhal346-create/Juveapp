import { PLAYER, WALLRUN } from '../config';
import type { EventBus } from '../core/EventBus';
import { CollisionSystem } from './CollisionSystem';
import { findPlatform } from './ObstacleManager';
import type { GameEvents, Platform, PlayerState, WallZone } from './types';

/** Integra velocidade vertical (gravidade com queda mais rápida). Partilhado com o Reachability. */
export function integrateVertical(p: { vy: number; y: number }, dt: number, gravityOn: boolean): void {
  if (gravityOn) {
    const g = PLAYER.gravity * (p.vy < 0 ? PLAYER.fallGravityMultiplier : 1);
    p.vy -= g * dt;
    if (p.vy < -PLAYER.maxFallSpeed) p.vy = -PLAYER.maxFallSpeed;
  }
  p.y += p.vy * dt;
}

const NO_WALLS: readonly WallZone[] = [];

/**
 * Física do jogador: integração com passo fixo, wall-run, plataformas que desabam e
 * resolução contra plataformas. Morte por choque lateral ou queda abaixo de `killY`.
 */
export class PhysicsSystem {
  readonly collision = new CollisionSystem();

  constructor(private readonly events?: EventBus<GameEvents>) {}

  step(p: PlayerState, platforms: readonly Platform[], dt: number, walls: readonly WallZone[] = NO_WALLS, time = 0): void {
    if (!p.alive) return;

    // Apoiado numa plataforma que está a desabar: desce com ela
    if (p.grounded && p.groundId) {
      const pl = findPlatform(platforms, p.groundId);
      if (pl && pl.kind === 'crumble' && pl.top < p.y) p.y = pl.top;
    }

    p.prevX = p.x;
    p.prevY = p.y;
    p.x += p.vx * dt;
    const wasGrounded = p.grounded;

    // Wall-run: no ar, dentro de um painel → desce devagar e recupera o salto duplo
    const wasWall = p.wallRunning;
    p.wallRunning = false;
    if (!p.grounded && !p.dashing && !p.slideQueued) {
      for (let i = 0; i < walls.length; i++) {
        const w = walls[i];
        if (w.x0 > p.x) break;
        if (p.x <= w.x1 && p.y >= w.y0 && p.y <= w.y1) {
          p.wallRunning = true;
          break;
        }
      }
    }
    if (p.wallRunning) {
      if (!wasWall) {
        if (p.jumpsUsed > 1) p.jumpsUsed = 1;
        this.events?.emit('wallRun', { x: p.x, y: p.y });
      }
      if (p.vy <= 0) {
        p.vy -= PLAYER.gravity * WALLRUN.gravityScale * dt;
        if (p.vy < -WALLRUN.sink) p.vy = -WALLRUN.sink;
        p.y += p.vy * dt;
      } else {
        integrateVertical(p, dt, true);
      }
    } else {
      integrateVertical(p, dt, !p.dashing && !(p.grounded && p.vy <= 0));
    }

    const res = this.collision.resolvePlatforms(p, platforms);

    if (res.contact === 'wall') {
      this.kill(p, 'wall');
      return;
    }

    if (res.contact === 'land' || res.contact === 'ground') {
      const impact = res.impact;
      p.y = res.top;
      p.vy = 0;
      p.groundId = res.platformId;
      p.wallRunning = false;
      if (!wasGrounded) {
        p.grounded = true;
        p.justLanded = true;
        p.jumpsUsed = 0;
        p.jumpHeld = false;
        p.airTime = 0;
        this.events?.emit('land', { x: p.x, y: p.y, impact });
      }
      const pl = findPlatform(platforms, res.platformId);
      if (pl && pl.kind === 'crumble' && pl.triggerAt < 0) {
        pl.triggerAt = time;
        this.events?.emit('crumble', { x: p.x, y: p.y });
      }
    } else if (wasGrounded) {
      // Saiu da plataforma sem saltar → começa a cair, com coyote time
      p.grounded = false;
      p.groundId = 0;
      p.coyote = PLAYER.coyoteTime;
    } else {
      p.groundId = 0;
    }

    if (p.y < PLAYER.killY) this.kill(p, 'fall');
  }

  kill(p: PlayerState, reason: PlayerState['deathReason']): void {
    if (!p.alive) return;
    p.alive = false;
    p.deathReason = reason;
    p.dashing = false;
    p.wallRunning = false;
    this.events?.emit('death', { x: p.x, y: p.y, reason: reason ?? 'fall' });
  }
}
