import { HAZARD, SIM } from '../config';
import { speedAt } from './Difficulty';
import { PhysicsSystem } from './PhysicsSystem';
import { PlayerController } from './PlayerController';

import type { Simulation } from './Simulation';
import type { Hazard, InputFrame, PlayerState } from './types';

type Action = 'none' | 'jump' | 'release' | 'slide' | 'air';

interface BotState {
  p: PlayerState;
  hold: boolean;
}

const DECISION_STEPS = 6; // 0.05 s
const HORIZON = 30; // decisões (1.5 s)
const NODE_BUDGET = 60000;

/**
 * Bot de pesquisa em profundidade com memoização. Usa só salto (com altura variável),
 * salto duplo e slide — NUNCA o dash — para provar que o percurso gerado é possível.
 * Os drones são tratados com a caixa de pior caso (oscilação máxima).
 */
export class AutoPilot {
  private controller = new PlayerController();
  private physics = new PhysicsSystem();
  private hazards: Hazard[] = [];
  private visited = new Set<string>();
  private nodes = 0;
  private hold = false;
  private input: InputFrame = { jumpPressed: false, jumpHeld: false, slidePressed: false, slideHeld: false, dashPressed: false };
  nodesTotal = 0;

  constructor(private sim: Simulation) {}

  private action: Action = 'none';
  private sub = 0;

  reset(): void {
    this.hold = false;
    this.sub = 0;
    this.action = 'none';
  }

  /** Preenche o input do próximo passo de simulação (decide a cada 0.05 s). */
  next(out: InputFrame): InputFrame {
    if (this.sub === 0) this.action = this.decide();
    this.fillInput(this.action, this.sub, out, this.hold);
    this.sub++;
    if (this.sub >= DECISION_STEPS) {
      this.sub = 0;
      this.hold = this.nextHold(this.action, this.hold);
    }
    return out;
  }

  /** Joga até `distance` metros ou até morrer. Devolve a distância atingida. */
  run(distance: number, maxSteps = 400000): number {
    const sim = this.sim;
    let steps = 0;
    while (sim.alive && sim.distance < distance && steps < maxSteps) {
      sim.step(this.next(this.input));
      steps++;
    }
    return sim.distance;
  }

  private decide(): Action {
    // Caixas de pior caso dos perigos
    this.hazards = this.sim.world.hazards.filter((h) => h.alive).map((h) => {
      const c = { ...h };
      if (h.kind === 'drone') { c.curY = h.y - HAZARD.drone.bob; c.h = h.h + HAZARD.drone.bob * 2; }
      else c.curY = h.y;
      return c;
    });
    this.visited.clear();
    this.nodes = 0;
    const root: BotState = { p: { ...this.sim.player }, hold: this.hold };
    for (const a of this.actions(root)) {
      const s = this.apply(root, a);
      if (s && this.search(s, 1)) {
        this.nodesTotal += this.nodes;
        return a;
      }
    }
    this.nodesTotal += this.nodes;
    return 'none';
  }

  private actions(s: BotState): Action[] {
    const p = s.p;
    const list: Action[] = ['none'];
    if (p.grounded || p.coyote > 0) list.push('jump', 'slide');
    else {
      if (s.hold) list.push('release');
      if (p.jumpsUsed < 2) list.push('air');
      list.push('slide');
    }
    return list;
  }

  private search(s: BotState, depth: number): boolean {
    if (depth >= HORIZON) return true;
    if (++this.nodes > NODE_BUDGET) return false;
    const p = s.p;
    const key = `${depth}|${Math.round(p.y * 20)}|${Math.round(p.vy * 2)}|${p.grounded ? 1 : 0}|${p.jumpsUsed}|${s.hold ? 1 : 0}|${p.sliding ? Math.round(p.slideTimer * 10) : -1}`;
    if (this.visited.has(key)) return false;
    this.visited.add(key);
    for (const a of this.actions(s)) {
      const n = this.apply(s, a);
      if (n && this.search(n, depth + 1)) return true;
    }
    return false;
  }

  private apply(s: BotState, a: Action): BotState | null {
    const p: PlayerState = { ...s.p };
    const input: InputFrame = { jumpPressed: false, jumpHeld: false, slidePressed: false, slideHeld: false, dashPressed: false };
    const platforms = this.sim.world.platforms;
    for (let i = 0; i < DECISION_STEPS; i++) {
      this.fillInput(a, i, input, s.hold);
      const dist = p.x - this.sim.startX;
      this.controller.update(p, input, SIM.dt, speedAt(dist));
      this.physics.step(p, platforms, SIM.dt);
      if (!p.alive) return null;
      if (p.invulnerable <= 0 && this.physics.collision.hitHazard(p, this.hazards)) return null;
    }
    return { p, hold: this.nextHold(a, s.hold) };
  }

  private fillInput(a: Action, i: number, inp: InputFrame, hold: boolean): void {
    inp.jumpPressed = (a === 'jump' || a === 'air') && i === 0;
    inp.jumpHeld = a === 'jump' || a === 'air' || (hold && a !== 'release' && a !== 'slide');
    inp.slidePressed = a === 'slide' && i === 0;
    inp.slideHeld = false;
    inp.dashPressed = false;
  }

  private nextHold(a: Action, hold: boolean): boolean {
    if (a === 'jump' || a === 'air') return true;
    if (a === 'release' || a === 'slide') return false;
    return hold;
  }
}

