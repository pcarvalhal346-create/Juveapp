import { PLAYER } from '../config';
import type { EventBus } from '../core/EventBus';
import type { GameEvents, InputFrame, PlayerState } from './types';

export function createPlayer(x = 0, y = 0): PlayerState {
  return {
    x,
    y,
    vx: 0,
    vy: 0,
    prevX: x,
    prevY: y,
    height: PLAYER.height,
    grounded: true,
    justLanded: false,
    jumpsUsed: 0,
    coyote: 0,
    jumpBuffer: 0,
    jumpHeld: false,
    sliding: false,
    slideTimer: 0,
    slideQueued: false,
    dashing: false,
    dashTimer: 0,
    dashCooldown: 0,
    invulnerable: 0,
    alive: true,
    deathReason: null,
    airTime: 0,
    wallRunning: false,
    groundId: 0,
  };
}

export function resetPlayer(p: PlayerState, x: number, y: number): void {
  Object.assign(p, createPlayer(x, y));
}

/**
 * Traduz intenções (InputFrame) em estado do jogador: salto variável, salto duplo,
 * coyote time, buffer de salto, slide / queda rápida e dash com cooldown.
 * Não integra posições (isso é do PhysicsSystem).
 */
export class PlayerController {
  constructor(private readonly events?: EventBus<GameEvents>) {}

  update(p: PlayerState, input: InputFrame, dt: number, runSpeed: number): void {
    if (!p.alive) return;

    // Temporizadores
    if (p.coyote > 0) p.coyote -= dt;
    if (p.jumpBuffer > 0) p.jumpBuffer -= dt;
    if (p.invulnerable > 0) p.invulnerable -= dt;
    if (p.dashCooldown > 0) {
      p.dashCooldown -= dt;
      if (p.dashCooldown <= 0) {
        p.dashCooldown = 0;
        this.events?.emit('dashReady', { x: p.x, y: p.y });
      }
    }
    if (p.dashing) {
      p.dashTimer -= dt;
      if (p.dashTimer <= 0) p.dashing = false;
    }
    if (!p.grounded) p.airTime += dt;

    // Aterragem com slide pedido no ar
    if (p.justLanded && p.slideQueued) {
      p.slideQueued = false;
      this.startSlide(p);
    }

    // Salto (com buffer)
    if (input.jumpPressed) p.jumpBuffer = PLAYER.jumpBufferTime;
    if (p.jumpBuffer > 0) {
      const canGroundJump = p.jumpsUsed === 0 && (p.grounded || p.coyote > 0);
      if (canGroundJump) {
        this.doJump(p, PLAYER.jumpVelocity, 1);
        this.events?.emit('jump', { x: p.x, y: p.y });
      } else if (!p.grounded && input.jumpPressed && p.jumpsUsed < 2) {
        // Salto no ar: se caiu de uma plataforma sem saltar, gasta o salto duplo.
        this.doJump(p, PLAYER.doubleJumpVelocity, 2);
        this.events?.emit('doubleJump', { x: p.x, y: p.y });
      }
    }

    // Salto variável: largar o botão corta a subida
    if (p.jumpHeld && !input.jumpHeld) {
      p.jumpHeld = false;
      if (p.vy > PLAYER.jumpCutVelocity) p.vy = PLAYER.jumpCutVelocity;
    }

    // Slide / queda rápida
    if (input.slidePressed) {
      if (p.grounded) {
        this.startSlide(p);
      } else {
        p.slideQueued = true;
        p.jumpHeld = false;
        if (p.vy > -PLAYER.fastFallVelocity) p.vy = -PLAYER.fastFallVelocity;
        if (p.dashing) p.dashing = false;
      }
    }
    if (p.sliding) {
      p.slideTimer += dt;
      const minDone = p.slideTimer >= PLAYER.slideTime;
      if ((minDone && !input.slideHeld) || p.slideTimer >= PLAYER.slideMaxTime || !p.grounded) {
        p.sliding = false;
      }
    }

    // Dash
    if (input.dashPressed && p.dashCooldown <= 0 && !p.dashing) {
      p.dashing = true;
      p.dashTimer = PLAYER.dashTime;
      p.dashCooldown = PLAYER.dashCooldown;
      p.invulnerable = PLAYER.dashTime + 0.1;
      p.slideQueued = false;
      if (p.vy < 0 || !p.grounded) p.vy = 0;
      this.events?.emit('dash', { x: p.x, y: p.y });
    }

    p.vx = runSpeed + (p.dashing ? PLAYER.dashSpeedBonus : 0);
    p.height = p.sliding ? PLAYER.slideHeight : PLAYER.height;
    p.justLanded = false;
  }

  private doJump(p: PlayerState, velocity: number, jumpsUsed: number): void {
    p.vy = velocity;
    p.grounded = false;
    p.jumpsUsed = jumpsUsed;
    p.coyote = 0;
    p.jumpBuffer = 0;
    p.jumpHeld = true;
    p.sliding = false;
    p.slideQueued = false;
    p.dashing = false;
  }

  private startSlide(p: PlayerState): void {
    if (!p.sliding) this.events?.emit('slide', { x: p.x, y: p.y });
    p.sliding = true;
    p.slideTimer = 0;
  }
}
