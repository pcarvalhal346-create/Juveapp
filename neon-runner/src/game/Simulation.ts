import { PLAYER, POWERUP, SIM } from '../config';
import { EventBus } from '../core/EventBus';
import { difficultyAt, speedAt } from './Difficulty';
import { ObstacleManager } from './ObstacleManager';
import { PhysicsSystem } from './PhysicsSystem';
import { PlayerController, createPlayer, resetPlayer } from './PlayerController';
import { Score } from './Score';
import type { GameEvents, InputFrame, PlayerState, PowerUpKind } from './types';
import { WorldGenerator } from './WorldGenerator';

/**
 * Partida completa sem dependências de browser: o GameEngine conduz uma instância destas em
 * passo fixo, e os testes (incluindo o bot) usam exatamente o mesmo código.
 */
export class Simulation {
  readonly events: EventBus<GameEvents>;
  readonly player: PlayerState = createPlayer();
  readonly world = new ObstacleManager();
  readonly generator = new WorldGenerator(this.world);
  readonly controller: PlayerController;
  readonly physics: PhysicsSystem;
  readonly score = new Score();
  readonly dt = SIM.dt;
  time = 0;
  seed = 1;
  startX = 0;
  private nextMilestone = 500;
  /** Power-ups ativos: segundos restantes (escudo: 1 = ativo). */
  readonly effects = { magnet: 0, double: 0, shield: 0 };
  /** Contadores da partida (missões, conquistas, ecrã de fim). */
  readonly stats = { jumps: 0, doubleJumps: 0, slides: 0, dashes: 0, drones: 0, wallRuns: 0, powerUps: 0, crumbles: 0 };
  /** Passos de simulação desde o início (o fantasma é indexado por isto). */
  steps = 0;

  constructor(events?: EventBus<GameEvents>) {
    this.events = events ?? new EventBus<GameEvents>();
    this.controller = new PlayerController(this.events);
    this.physics = new PhysicsSystem(this.events);
    const st = this.stats;
    this.events.on('jump', () => st.jumps++);
    this.events.on('doubleJump', () => st.doubleJumps++);
    this.events.on('slide', () => st.slides++);
    this.events.on('dash', () => st.dashes++);
    this.events.on('droneDestroyed', () => st.drones++);
    this.events.on('wallRun', () => st.wallRuns++);
    this.events.on('powerUp', () => st.powerUps++);
    this.events.on('crumble', () => st.crumbles++);
  }

  reset(seed: number): void {
    this.seed = seed;
    this.time = 0;
    this.steps = 0;
    for (const k of Object.keys(this.stats) as (keyof typeof this.stats)[]) this.stats[k] = 0;
    this.startX = 0;
    this.nextMilestone = 500;
    this.score.reset();
    this.effects.magnet = this.effects.double = this.effects.shield = 0;
    this.generator.reset(seed, this.startX);
    resetPlayer(this.player, this.startX, 0);
    this.player.vx = speedAt(0);
    this.generator.ensureAhead(this.player.x);
  }

  get distance(): number {
    return Math.max(0, this.player.x - this.startX);
  }

  get speed(): number {
    return speedAt(this.distance);
  }

  get difficulty(): number {
    return difficultyAt(this.distance);
  }

  get alive(): boolean {
    return this.player.alive;
  }

  step(input: InputFrame): void {
    const p = this.player;
    if (!p.alive) return;
    const dt = this.dt;
    this.time += dt;
    this.steps++;

    this.controller.update(p, input, dt, this.speed);
    this.physics.step(p, this.world.platforms, dt, this.world.walls, this.time);
    if (!p.alive) return;

    this.world.update(dt, p.x);
    const fx = this.effects;
    if (fx.magnet > 0) fx.magnet = Math.max(0, fx.magnet - dt);
    if (fx.double > 0) fx.double = Math.max(0, fx.double - dt);

    // Perigos: o dash (e a breve invulnerabilidade a seguir) atravessa tudo e destrói drones.
    const hit = this.physics.collision.hitHazard(p, this.world.hazards);
    if (hit) {
      if (p.invulnerable > 0) {
        if (hit.kind === 'drone') {
          hit.alive = false;
          this.score.addDrone();
          this.events.emit('droneDestroyed', { x: hit.x, y: hit.curY + hit.h / 2 });
        }
      } else if (fx.shield > 0) {
        // O escudo absorve o golpe (e destrói o drone)
        fx.shield = 0;
        p.invulnerable = POWERUP.shieldGrace;
        if (hit.kind === 'drone') {
          hit.alive = false;
          this.score.addDrone();
          this.events.emit('droneDestroyed', { x: hit.x, y: hit.curY + hit.h / 2 });
        }
        this.events.emit('shieldBreak', { x: p.x, y: p.y + 0.9 });
      } else {
        this.physics.kill(p, hit.kind);
        return;
      }
    }

    // Power-ups
    const pw = this.world.powerUps;
    const cy = p.y + p.height / 2;
    for (let i = 0; i < pw.length; i++) {
      const u = pw[i];
      if (u.taken) continue;
      const dx = u.x - p.x, dy = u.y - cy;
      if (Math.abs(dx) < POWERUP.radius + PLAYER.width / 2 && Math.abs(dy) < POWERUP.radius + p.height / 2) {
        u.taken = true;
        this.applyPowerUp(u.kind);
        this.events.emit('powerUp', { x: u.x, y: u.y, kind: u.kind });
      }
    }

    // Íman: atrai créditos próximos
    if (fx.magnet > 0) {
      const cr = this.world.credits;
      const r2 = POWERUP.magnetRadius * POWERUP.magnetRadius;
      const step = POWERUP.magnetSpeed * dt;
      for (let i = 0; i < cr.length; i++) {
        const c = cr[i];
        if (c.collected) continue;
        const dx = p.x - c.x, dy = cy - c.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < r2 && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const k = Math.min(1, step / d);
          c.x += dx * k + p.vx * dt;
          c.y += dy * k;
        }
      }
    }

    this.physics.collision.collectCredits(p, this.world.credits, (c) => {
      const points = this.score.addCredit(fx.double > 0 ? 2 : 1);
      this.events.emit('credit', { x: c.x, y: c.y, multiplier: this.score.multiplier, points });
    });

    this.score.distance = this.distance;
    this.score.update(dt);
    if (this.distance >= this.nextMilestone) {
      this.events.emit('milestone', { distance: this.nextMilestone });
      this.nextMilestone += 500;
    }

    this.generator.ensureAhead(p.x);
  }

  private applyPowerUp(kind: PowerUpKind): void {
    if (kind === 'magnet') this.effects.magnet = POWERUP.magnetTime;
    else if (kind === 'double') this.effects.double = POWERUP.doubleTime;
    else this.effects.shield = 1;
  }
}
