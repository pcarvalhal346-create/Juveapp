import { describe, expect, it } from 'vitest';
import { CRUMBLE, POWERUP, SCORE, SIM, WALLRUN } from '../src/config';
import { EventBus } from '../src/core/EventBus';
import { hazardYAt, platformTopAt } from '../src/game/ObstacleManager';
import { PhysicsSystem } from '../src/game/PhysicsSystem';
import { PlayerController, createPlayer } from '../src/game/PlayerController';
import { Simulation } from '../src/game/Simulation';
import { emptyInput, type GameEvents, type Hazard, type Platform, type WallZone } from '../src/game/types';

const dt = SIM.dt;
const plat = (x0: number, x1: number, top: number, id = 1, kind: Platform['kind'] = 'solid'): Platform =>
  ({ x0, x1, top, id, kind, baseTop: top, triggerAt: -1 });

describe('Wall-run', () => {
  it('um painel sobre um precipício largo permite atravessá-lo e repõe o salto duplo', () => {
    const bus = new EventBus<GameEvents>();
    const events: string[] = [];
    bus.on('wallRun', () => events.push('wall'));
    bus.on('doubleJump', () => events.push('double'));
    const ctrl = new PlayerController(bus);
    const phys = new PhysicsSystem(bus);
    const p = createPlayer();
    p.vx = 14;
    const gapEnd = 40;
    const platforms = [plat(-50, 10, 0, 1), plat(gapEnd, 500, 0, 2)];
    const walls: WallZone[] = [{ x0: 10.6, x1: gapEnd - 0.4, y0: WALLRUN.bandBottom, y1: WALLRUN.bandTop, id: 1 }];
    let t = 0;
    let jumped = false, released = false, second = false;
    for (let i = 0; i < 2000 && p.alive && p.x < gapEnd + 5; i++) {
      const inp = emptyInput();
      if (!jumped && p.x > 9) { inp.jumpPressed = true; jumped = true; }
      inp.jumpHeld = jumped && !released;
      if (jumped && p.vy < 0) released = true;
      // salto final no fim do painel
      if (!second && p.x > gapEnd - 3) { inp.jumpPressed = true; inp.jumpHeld = true; second = true; }
      ctrl.update(p, inp, dt, 14);
      t += dt;
      phys.step(p, platforms, dt, walls, t);
    }
    expect(p.alive).toBe(true);
    expect(p.x).toBeGreaterThan(gapEnd);
    expect(events).toContain('wall');
    // sem painel, o mesmo precipício é mortal
    const q = createPlayer();
    q.vx = 14;
    for (let i = 0; i < 2000 && q.alive && q.x < gapEnd + 5; i++) {
      const inp = emptyInput();
      if (q.x > 9 && q.grounded) { inp.jumpPressed = true; }
      inp.jumpHeld = true;
      if (!q.grounded && q.jumpsUsed < 2 && q.vy < -2) inp.jumpPressed = true;
      new PlayerController().update(q, inp, dt, 14);
      phys.step(q, platforms, dt);
    }
    expect(q.alive).toBe(false);
  });
});

describe('Plataformas instáveis', () => {
  it('caem depois de pisadas, com atraso', () => {
    const pl = plat(0, 5, 2, 7, 'crumble');
    expect(platformTopAt(pl, 100)).toBe(2);
    pl.triggerAt = 1;
    expect(platformTopAt(pl, 1 + CRUMBLE.delay * 0.9)).toBe(2);
    expect(platformTopAt(pl, 1 + CRUMBLE.delay + 0.5)).toBeLessThan(2 - 2);
  });

  it('a física ativa-as quando o jogador as pisa', () => {
    const bus = new EventBus<GameEvents>();
    let crumbled = 0;
    bus.on('crumble', () => crumbled++);
    const phys = new PhysicsSystem(bus);
    const p = createPlayer();
    p.vx = 8;
    const cr = plat(-1, 3, 0, 5, 'crumble');
    for (let i = 0; i < 10; i++) phys.step(p, [cr], dt, [], i * dt);
    expect(cr.triggerAt).toBeGreaterThanOrEqual(0);
    expect(crumbled).toBe(1);
    expect(p.groundId).toBe(5);
  });
});

describe('Drones de patrulha', () => {
  it('sobem e descem entre y e y + amplitude', () => {
    const h = { kind: 'drone', x: 0, y: 1, w: 1, h: 0.6, curY: 1, alive: true, phase: 0, amp: 2, id: 1 } as Hazard;
    let lo = Infinity, hi = -Infinity;
    for (let t = 0; t < 10; t += 0.01) { const y = hazardYAt(h, t); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    expect(lo).toBeGreaterThanOrEqual(1 - 1e-6);
    expect(hi).toBeLessThanOrEqual(3 + 1e-6);
    expect(hi - lo).toBeGreaterThan(1.9);
  });
});

describe('Power-ups', () => {
  function simWithPowerUp(kind: 'magnet' | 'shield' | 'double') {
    const sim = new Simulation();
    sim.reset(3);
    const got: string[] = [];
    sim.events.on('powerUp', (e) => got.push(e.kind));
    sim.world.spawnPowerUp(kind, sim.player.x + 2, sim.player.y + 1);
    for (let i = 0; i < 60; i++) sim.step(emptyInput());
    return { sim, got };
  }

  it('apanhar ativa o efeito com a duração configurada', () => {
    const m = simWithPowerUp('magnet');
    expect(m.got).toEqual(['magnet']);
    expect(m.sim.effects.magnet).toBeGreaterThan(POWERUP.magnetTime - 1);
    const d = simWithPowerUp('double');
    expect(d.sim.effects.double).toBeGreaterThan(POWERUP.doubleTime - 1);
    expect(simWithPowerUp('shield').sim.effects.shield).toBe(1);
  });

  it('x2 duplica os pontos dos créditos', () => {
    const { sim } = simWithPowerUp('double');
    const before = sim.score.creditPoints;
    sim.world.spawnCredit(sim.player.x + 1, sim.player.y + 0.8);
    for (let i = 0; i < 30; i++) sim.step(emptyInput());
    expect(sim.score.creditPoints - before).toBe(SCORE.perCredit * 2);
  });

  it('o íman puxa créditos que estão fora do caminho', () => {
    const { sim } = simWithPowerUp('magnet');
    const c = sim.world.spawnCredit(sim.player.x + 6, sim.player.y + 4)!;
    for (let i = 0; i < 120; i++) sim.step(emptyInput());
    expect(c.collected).toBe(true);
    // sem íman, o mesmo crédito fica por apanhar
    const plain = new Simulation();
    plain.reset(3);
    const c2 = plain.world.spawnCredit(plain.player.x + 6, plain.player.y + 4)!;
    for (let i = 0; i < 120; i++) plain.step(emptyInput());
    expect(c2.collected).toBe(false);
  });

  it('o escudo absorve um golpe e depois desaparece', () => {
    const { sim } = simWithPowerUp('shield');
    let broke = 0;
    sim.events.on('shieldBreak', () => broke++);
    sim.world.spawnHazard('barrier', sim.player.x + 3, sim.player.y);
    for (let i = 0; i < 120; i++) sim.step(emptyInput());
    expect(sim.alive).toBe(true);
    expect(broke).toBe(1);
    expect(sim.effects.shield).toBe(0);
    sim.world.spawnHazard('barrier', sim.player.x + 3, sim.player.y);
    for (let i = 0; i < 120; i++) sim.step(emptyInput());
    expect(sim.alive).toBe(false);
  });
});

describe('Estatísticas da partida', () => {
  it('contam saltos e slides e reiniciam no reset', () => {
    const sim = new Simulation();
    sim.reset(9);
    sim.step({ ...emptyInput(), jumpPressed: true, jumpHeld: true });
    for (let i = 0; i < 200; i++) sim.step(emptyInput());
    sim.step({ ...emptyInput(), slidePressed: true });
    expect(sim.stats.jumps).toBe(1);
    expect(sim.stats.slides).toBe(1);
    sim.reset(9);
    expect(sim.stats.jumps).toBe(0);
    expect(sim.steps).toBe(0);
  });
});
