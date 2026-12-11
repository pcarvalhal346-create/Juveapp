import { describe, expect, it } from 'vitest';
import { HAZARD, PLAYER, SCORE, WORLD } from '../src/config';
import { difficultyAt, reactTimeAt, speedAt } from '../src/game/Difficulty';
import { maxJumpHeight, simulateJump } from '../src/game/Reachability';
import { Score } from '../src/game/Score';
import { Simulation } from '../src/game/Simulation';
import { emptyInput } from '../src/game/types';
import { AutoPilot } from '../src/game/AutoPilot';

describe('Difficulty', () => {
  it('a velocidade cresce de forma monótona e limitada', () => {
    let prev = 0;
    for (let d = 0; d <= 20000; d += 250) {
      const v = speedAt(d);
      expect(v).toBeGreaterThanOrEqual(prev);
      expect(v).toBeLessThanOrEqual(23);
      prev = v;
    }
    expect(speedAt(0)).toBe(10);
    expect(difficultyAt(0)).toBe(0);
    expect(difficultyAt(1e6)).toBe(1);
    expect(reactTimeAt(1)).toBeLessThan(reactTimeAt(0));
  });
});

describe('Score', () => {
  it('soma distância, créditos com combo e drones', () => {
    const s = new Score();
    s.distance = 123.9;
    const n = SCORE.comboStep;
    for (let i = 0; i < n; i++) s.addCredit();
    expect(s.multiplier).toBe(2);
    s.addDrone();
    expect(s.total).toBe(123 + (n - 1) * SCORE.perCredit + 2 * SCORE.perCredit + SCORE.perDrone);
    s.update(10);
    expect(s.combo).toBe(0);
    expect(s.multiplier).toBe(1);
  });
});

describe('Reachability', () => {
  it('o alcance cresce com a velocidade e o salto duplo vai mais longe', () => {
    const a = simulateJump(10, 0).range;
    const b = simulateJump(20, 0).range;
    const c = simulateJump(10, 0, true).range;
    expect(a).toBeGreaterThan(5);
    expect(b).toBeGreaterThan(a * 1.9);
    expect(c).toBeGreaterThan(a * 1.5);
    expect(maxJumpHeight(true)).toBeGreaterThan(maxJumpHeight(false));
    expect(simulateJump(10, 50).range).toBe(0);
  });
});

describe('WorldGenerator — garantias de percurso', () => {
  const seeds = [1, 2, 3, 7, 42, 1337, 2024, 99991];

  for (const seed of seeds) {
    it(`semente ${seed}: plataformas, precipícios e subidas dentro do alcance`, () => {
      const sim = new Simulation();
      sim.generator.recordLog = true;
      sim.reset(seed);
      // Gera 6 km de mundo de uma vez (sem reciclar)
      const all: { x0: number; x1: number; top: number }[] = [];
      let lastId = 0;
      for (let x = 0; x < 6000; x += 100) {
        sim.generator.ensureAhead(x);
        for (const p of sim.world.platforms) if (p.id > lastId) { all.push({ ...p }); lastId = p.id; }
        sim.world.update(0, x); // recicla para não esgotar as pools
      }
      // Re-sincroniza x1 finais (a plataforma aberta cresce depois de copiada)
      expect(all.length).toBeGreaterThan(40);

      for (const rec of sim.generator.log) {
        if (rec.pattern === 'wallRun') {
          // Precipício largo: o painel cobre-o e o que sobra cabe num salto simples
          const range = simulateJump(rec.speed, 0, false).range;
          expect(rec.wall).toBeDefined();
          expect(rec.gap! - rec.wall!).toBeLessThanOrEqual(range * WORLD.gapSafetySingle);
          continue;
        }
        if (rec.gap !== undefined && rec.gap > 0) {
          const range = simulateJump(rec.speed, rec.dh ?? 0, !!rec.double).range;
          const safety = rec.double ? WORLD.gapSafetyDouble : WORLD.gapSafetySingle;
          expect(rec.gap, `${rec.pattern} @${rec.x.toFixed(0)}`).toBeLessThanOrEqual(range * safety + 1e-6);
        }
        if (rec.dh !== undefined && rec.dh > 0) {
          expect(rec.dh).toBeLessThanOrEqual(maxJumpHeight(false) * WORLD.riseSafety + 1e-6);
        }
      }
      for (const p of all) {
        expect(p.top).toBeGreaterThanOrEqual(WORLD.minGroundY);
        expect(p.top).toBeLessThanOrEqual(WORLD.maxGroundY);
      }
      const kinds = new Set(sim.generator.log.map((r) => r.pattern));
      for (const k of ['gap', 'barrier', 'laser', 'droneMid', 'stepUp']) expect(kinds.has(k as never)).toBe(true);
    });
  }

  it('a mesma semente gera o mesmo mundo', () => {
    const a = new Simulation(); a.reset(5);
    const b = new Simulation(); b.reset(5);
    expect(a.world.platforms.map((p) => [p.x0, p.x1, p.top])).toEqual(b.world.platforms.map((p) => [p.x0, p.x1, p.top]));
    expect(a.world.hazards.map((h) => [h.kind, h.x, h.y])).toEqual(b.world.hazards.map((h) => [h.kind, h.x, h.y]));
  });

  it('lasers obrigam a deslizar e drones médios deixam espaço para o slide', () => {
    expect(HAZARD.laser.bottom).toBeGreaterThan(PLAYER.slideHeight);
    expect(HAZARD.laser.bottom).toBeLessThan(PLAYER.height);
    expect(1.2 - HAZARD.drone.bob).toBeGreaterThan(PLAYER.slideHeight);
  });
});

describe('Simulation', () => {
  it('sem input, o jogador acaba por morrer (o mundo tem desafios reais)', () => {
    const sim = new Simulation();
    sim.reset(11);
    const input = emptyInput();
    for (let i = 0; i < 120 * 120 && sim.alive; i++) sim.step(input);
    expect(sim.alive).toBe(false);
    expect(sim.distance).toBeGreaterThan(WORLD.startRunway - 1);
  });

  it('o dash atravessa perigos e destrói drones', () => {
    const sim = new Simulation();
    sim.reset(1);
    const p = sim.player;
    const h = sim.world.spawnHazard('drone', p.x + 2, p.y + 0.5)!;
    let destroyed = 0;
    sim.events.on('droneDestroyed', () => destroyed++);
    sim.step({ ...emptyInput(), dashPressed: true });
    for (let i = 0; i < 30; i++) sim.step(emptyInput());
    expect(sim.alive).toBe(true);
    expect(destroyed).toBe(1);
    expect(h.alive).toBe(false);
    expect(sim.score.drones).toBe(1);
  });

  it('bater numa barreira sem dash mata', () => {
    const sim = new Simulation();
    sim.reset(1);
    const p = sim.player;
    sim.world.spawnHazard('barrier', p.x + 2, 0);
    let reason = '';
    sim.events.on('death', (e) => (reason = e.reason));
    for (let i = 0; i < 60 && sim.alive; i++) sim.step(emptyInput());
    expect(sim.alive).toBe(false);
    expect(reason).toBe('barrier');
  });

  it('recolhe créditos e soma pontos', () => {
    const sim = new Simulation();
    sim.reset(1);
    const p = sim.player;
    sim.world.spawnCredit(p.x + 3, 0.8);
    for (let i = 0; i < 60; i++) sim.step(emptyInput());
    expect(sim.score.credits).toBe(1);
    expect(sim.score.creditPoints).toBe(SCORE.perCredit);
    expect(sim.score.total).toBe(Math.floor(sim.distance) + SCORE.perCredit);
  });
});

describe('Bot de pesquisa (sem dash) — todo o percurso é possível', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    it(`semente ${seed}: sobrevive 2500 m`, () => {
      const sim = new Simulation();
      sim.reset(seed);
      const bot = new AutoPilot(sim);
      const reached = bot.run(2500);
      expect(sim.player.deathReason, `morreu aos ${reached.toFixed(0)} m`).toBeNull();
      expect(reached).toBeGreaterThanOrEqual(2500);
    });
  }

  it('semente 77: sobrevive até à dificuldade máxima (4500 m)', () => {
    const sim = new Simulation();
    sim.reset(77);
    const bot = new AutoPilot(sim);
    const reached = bot.run(4500);
    expect(sim.player.deathReason, `morreu aos ${reached.toFixed(0)} m`).toBeNull();
  });
});
