import { beforeEach, describe, expect, it } from 'vitest';
import { PLAYER, SIM } from '../src/config';
import { EventBus } from '../src/core/EventBus';
import { PhysicsSystem } from '../src/game/PhysicsSystem';
import { PlayerController, createPlayer } from '../src/game/PlayerController';
import { emptyInput, type GameEvents, type InputFrame, type Platform, type PlayerState } from '../src/game/types';

const dt = SIM.dt;
const plat = (x0: number, x1: number, top: number, id = 1): Platform => ({ x0, x1, top, id, kind: 'solid', baseTop: top, triggerAt: -1 });
const floor: Platform[] = [plat(-100, 10000, 0)];

let bus: EventBus<GameEvents>;
let ctrl: PlayerController;
let phys: PhysicsSystem;
let p: PlayerState;
let events: string[];

function step(input: Partial<InputFrame> = {}, n = 1, platforms = floor) {
  for (let i = 0; i < n; i++) {
    ctrl.update(p, { ...emptyInput(), ...input }, dt, 10);
    phys.step(p, platforms, dt);
  }
}

/** Corre até voltar ao chão e devolve a altura máxima. */
function untilLanded(hold: (i: number) => boolean, platforms = floor): number {
  let apex = p.y;
  for (let i = 0; i < 400 && !p.grounded; i++) {
    step({ jumpHeld: hold(i) }, 1, platforms);
    apex = Math.max(apex, p.y);
  }
  return apex;
}

beforeEach(() => {
  bus = new EventBus<GameEvents>();
  events = [];
  for (const e of ['jump', 'doubleJump', 'land', 'slide', 'dash', 'dashReady', 'death'] as const) bus.on(e, () => events.push(e));
  ctrl = new PlayerController(bus);
  phys = new PhysicsSystem(bus);
  p = createPlayer(0, 0);
});

describe('PlayerController', () => {
  it('corre automaticamente à velocidade da pista', () => {
    step({}, 120);
    expect(p.x).toBeCloseTo(10, 1);
    expect(p.grounded).toBe(true);
  });

  it('salto com altura variável: segurar salta mais alto do que tocar', () => {
    step({ jumpPressed: true, jumpHeld: true });
    const full = untilLanded(() => true);
    p = createPlayer(0, 0);
    step({ jumpPressed: true, jumpHeld: true });
    const tap = untilLanded(() => false);
    expect(full).toBeGreaterThan(2.0);
    expect(tap).toBeLessThan(full * 0.5);
    expect(events.filter((e) => e === 'jump')).toHaveLength(2);
    expect(events.filter((e) => e === 'land')).toHaveLength(2);
  });

  it('salto duplo no ar, mas não um terceiro', () => {
    step({ jumpPressed: true, jumpHeld: true });
    step({ jumpHeld: true }, 20);
    step({ jumpPressed: true, jumpHeld: true });
    expect(p.jumpsUsed).toBe(2);
    expect(p.vy).toBeCloseTo(PLAYER.doubleJumpVelocity - PLAYER.gravity * dt, 3);
    step({ jumpHeld: true }, 10);
    const vyBefore = p.vy;
    step({ jumpPressed: true, jumpHeld: true });
    expect(p.vy).toBeLessThan(vyBefore);
    expect(events.filter((e) => e === 'doubleJump')).toHaveLength(1);
  });

  it('coyote time: ainda salta logo depois de sair da plataforma', () => {
    const edge: Platform[] = [plat(-100, 1, 0)];
    // Avança até sair da borda
    for (let i = 0; i < 200 && p.grounded; i++) step({}, 1, edge);
    expect(p.grounded).toBe(false);
    step({}, 3, edge); // 25 ms depois
    step({ jumpPressed: true, jumpHeld: true }, 1, edge);
    expect(p.jumpsUsed).toBe(1);
    expect(events).toContain('jump');
  });

  it('sem coyote time, um salto tardio usa o salto duplo', () => {
    const edge: Platform[] = [plat(-100, 1, 0)];
    for (let i = 0; i < 200 && p.grounded; i++) step({}, 1, edge);
    step({}, Math.ceil(PLAYER.coyoteTime / dt) + 2, edge);
    step({ jumpPressed: true, jumpHeld: true }, 1, edge);
    expect(p.jumpsUsed).toBe(2);
    expect(events).toContain('doubleJump');
  });

  it('buffer de salto: carregar pouco antes de aterrar salta ao tocar no chão', () => {
    step({ jumpPressed: true, jumpHeld: true });
    step({ jumpHeld: true }, 20);
    step({ jumpPressed: true, jumpHeld: true }); // salto duplo: já não há saltos no ar
    for (let i = 0; i < 400 && !(p.vy < 0 && p.y < 0.5); i++) step({ jumpHeld: true });
    step({ jumpPressed: true, jumpHeld: true }); // fica em buffer
    expect(p.grounded).toBe(false);
    let jumpedAgain = false;
    for (let i = 0; i < 20; i++) {
      step({ jumpHeld: true });
      if (p.vy > 0) { jumpedAgain = true; break; }
    }
    expect(jumpedAgain).toBe(true);
    expect(p.jumpsUsed).toBe(1);
  });

  it('slide reduz a caixa de colisão e termina sozinho', () => {
    step({ slidePressed: true, slideHeld: true });
    expect(p.sliding).toBe(true);
    expect(p.height).toBe(PLAYER.slideHeight);
    step({}, Math.ceil(PLAYER.slideTime / dt) + 2);
    expect(p.sliding).toBe(false);
    expect(p.height).toBe(PLAYER.height);
  });

  it('segurar o slide prolonga-o até ao máximo', () => {
    step({ slidePressed: true, slideHeld: true });
    step({ slideHeld: true }, Math.ceil(PLAYER.slideTime / dt) + 10);
    expect(p.sliding).toBe(true);
    step({ slideHeld: true }, Math.ceil((PLAYER.slideMaxTime - PLAYER.slideTime) / dt));
    expect(p.sliding).toBe(false);
  });

  it('slide no ar faz queda rápida e desliza ao aterrar', () => {
    step({ jumpPressed: true, jumpHeld: true });
    step({ jumpHeld: true }, 10);
    step({ slidePressed: true, slideHeld: true });
    expect(p.vy).toBeLessThanOrEqual(-PLAYER.fastFallVelocity + 0.01);
    for (let i = 0; i < 200 && !p.grounded; i++) step({ slideHeld: true });
    step({ slideHeld: true });
    expect(p.sliding).toBe(true);
  });

  it('saltar cancela o slide', () => {
    step({ slidePressed: true, slideHeld: true });
    step({ jumpPressed: true, jumpHeld: true });
    expect(p.sliding).toBe(false);
    expect(p.vy).toBeGreaterThan(0);
  });

  it('dash: acelera, suspende a gravidade, dá invulnerabilidade e respeita o cooldown', () => {
    step({ jumpPressed: true, jumpHeld: true });
    step({ jumpHeld: true }, 30);
    step({ dashPressed: true });
    expect(p.dashing).toBe(true);
    expect(p.vx).toBe(10 + PLAYER.dashSpeedBonus);
    expect(p.invulnerable).toBeGreaterThan(0);
    const y = p.y;
    step({}, 10);
    expect(p.y).toBeCloseTo(y, 5); // sem gravidade durante o dash
    step({}, Math.ceil(PLAYER.dashTime / dt));
    expect(p.dashing).toBe(false);
    step({ dashPressed: true });
    expect(p.dashing).toBe(false); // em cooldown
    step({}, Math.ceil(PLAYER.dashCooldown / dt));
    expect(events).toContain('dashReady');
    step({ dashPressed: true });
    expect(p.dashing).toBe(true);
    expect(events.filter((e) => e === 'dash')).toHaveLength(2);
  });
});
