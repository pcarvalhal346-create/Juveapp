import { SIM } from '../config';
import { EventBus } from '../core/EventBus';
import { difficultyAt, speedAt } from './Difficulty';
import { ObstacleManager } from './ObstacleManager';
import { PhysicsSystem } from './PhysicsSystem';
import { PlayerController, createPlayer, resetPlayer } from './PlayerController';
import { Score } from './Score';
import type { GameEvents, InputFrame, PlayerState } from './types';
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

  constructor(events?: EventBus<GameEvents>) {
    this.events = events ?? new EventBus<GameEvents>();
    this.controller = new PlayerController(this.events);
    this.physics = new PhysicsSystem(this.events);
  }

  reset(seed: number): void {
    this.seed = seed;
    this.time = 0;
    this.startX = 0;
    this.nextMilestone = 500;
    this.score.reset();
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

    this.controller.update(p, input, dt, this.speed);
    this.physics.step(p, this.world.platforms, dt);
    if (!p.alive) return;

    this.world.update(dt, p.x);

    // Perigos: o dash (e a breve invulnerabilidade a seguir) atravessa tudo e destrói drones.
    const hit = this.physics.collision.hitHazard(p, this.world.hazards);
    if (hit) {
      if (p.invulnerable > 0) {
        if (hit.kind === 'drone') {
          hit.alive = false;
          this.score.addDrone();
          this.events.emit('droneDestroyed', { x: hit.x, y: hit.curY + hit.h / 2 });
        }
      } else {
        this.physics.kill(p, hit.kind);
        return;
      }
    }

    this.physics.collision.collectCredits(p, this.world.credits, (c) => {
      const points = this.score.addCredit();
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
}

