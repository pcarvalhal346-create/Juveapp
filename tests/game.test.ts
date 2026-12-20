import { describe, expect, it } from 'vitest';
import { BOT, GRENADE, PLAYER, SCOPE, WORLD } from '../src/config';
import { Game } from '../src/game/Game';
import { emptyInput, type InputFrame } from '../src/game/types';
import { WEAPONS, canFire, consumeShot, damageAt, newWeaponState, startReload, tickWeapon } from '../src/game/Weapons';
import { B } from '../src/world/blocks';

const G = WORLD.ground;
const inp = (o: Partial<InputFrame> = {}): InputFrame => ({ ...emptyInput(), ...o });

/** Jogo sem vagas automáticas (fase de pausa longa) para testes controlados. */
function quiet(): Game {
  const g = new Game();
  g.reset(3);
  g.phaseT = 1e9;
  return g;
}

/** Põe o jogador a olhar exatamente para um ponto. */
function aimAt(g: Game, x: number, y: number, z: number): void {
  const e = g.eyePos();
  const dx = x - e.x, dy = y - e.y, dz = z - e.z;
  g.player.yaw = Math.atan2(-dx, -dz);
  g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
}

describe('Armas', () => {
  it('cadência, carregador e recarga', () => {
    const s = newWeaponState(WEAPONS[0]);
    let shots = 0;
    for (let i = 0; i < 60; i++) { // 1 s
      if (canFire(s)) { consumeShot(s); shots++; }
      tickWeapon(s, 1 / 60);
    }
    expect(shots).toBeGreaterThanOrEqual(10);
    expect(shots).toBeLessThanOrEqual(11); // 640 rpm ≈ 10.7/s
    expect(startReload(s)).toBe(true);
    expect(canFire(s)).toBe(false);
    let done = false;
    for (let i = 0; i < 200 && !done; i++) done = tickWeapon(s, 1 / 60);
    expect(s.ammo).toBe(30);
    expect(s.reserve).toBe(150 - shots);
    expect(startReload(s)).toBe(false); // cheio
  });

  it('dano cai com a distância e a cabeça multiplica', () => {
    const ar = WEAPONS[0];
    expect(damageAt(ar, 5, false)).toBe(ar.damage);
    expect(damageAt(ar, 500, false)).toBeCloseTo(ar.damage * 0.6);
    expect(damageAt(ar, 5, true)).toBeCloseTo(ar.damage * ar.headMult);
    expect(damageAt(WEAPONS[2], 100, true)).toBeGreaterThanOrEqual(100); // sniper: 1 tiro na cabeça
  });
});

describe('Mira (ADS)', () => {
  it('estabiliza em 1 a segurar a mira e volta a 0 ao largar, sem oscilar', () => {
    const g = quiet();
    for (let i = 0; i < 60; i++) g.step(inp({ ads: true }));
    const seen = new Set<number>();
    for (let i = 0; i < 30; i++) { g.step(inp({ ads: true })); seen.add(g.player.ads); }
    expect([...seen]).toEqual([1]);
    for (let i = 0; i < 60; i++) g.step(inp());
    expect(g.player.ads).toBe(0);
  });
});

/** Abre uma arena vazia (ar) à volta do jogador. */
function arena(g: Game, r: number): void {
  const pb = g.player.body;
  const cx = Math.floor(pb.x), cz = Math.floor(pb.z);
  for (let y = G; y < G + 8; y++) for (let z = cz - r; z <= cz + r; z++) for (let x = cx - r; x <= cx + r; x++) g.world.set(x, y, z, B.Air);
  for (let z = cz - r; z <= cz + r; z++) for (let x = cx - r; x <= cx + r; x++) g.world.set(x, G - 1, z, B.Concrete);
}

describe('Movimento', () => {
  it('escala um muro de 2 blocos ao saltar contra ele, mas não um de 3', () => {
    for (const hgt of [2, 3]) {
      const g = quiet();
      arena(g, 8);
      const pb = g.player.body;
      pb.x = Math.floor(pb.x) + 0.5; pb.z = Math.floor(pb.z) + 0.5; pb.y = G;
      g.player.yaw = 0; // frente = -z
      const wz = Math.floor(pb.z) - 2;
      for (let x = Math.floor(pb.x) - 2; x <= Math.floor(pb.x) + 2; x++) for (let y = G; y < G + hgt; y++) g.world.set(x, y, wz, B.Brick);
      for (let i = 0; i < 20; i++) g.step(inp());
      let stoodOnTop = false;
      for (let i = 0; i < 90; i++) {
        g.step(inp({ moveZ: 1, jump: i > 15 && i < 20 }));
        if (pb.onGround && Math.abs(pb.y - (G + hgt)) < 1e-3) stoodOnTop = true;
      }
      expect(stoodOnTop).toBe(hgt === 2);
      if (hgt === 3) expect(pb.z).toBeGreaterThan(wz + 1);
    }
  });
});

describe('Mira (ADS)', () => {
  it('a luneta oscila e suster a respiração (Shift) quase a para, por tempo limitado', () => {
    const g = quiet();
    g.step(inp({ weapon: 2 }));
    for (let i = 0; i < 60; i++) g.step(inp({ ads: true }));
    const mag = () => { const o = g.aimOffset(); return Math.hypot(o.yaw, o.pitch); };
    let free = 0;
    for (let i = 0; i < 60 * 8; i++) { g.step(inp({ ads: true })); free = Math.max(free, mag()); }
    expect(free).toBeGreaterThan(0.004);
    // No mesmo instante, suster reduz a oscilação para uma fração
    const now = mag();
    g.player.holding = true;
    expect(mag()).toBeLessThan(now * 0.15 + 1e-9);
    g.player.holding = false;
    // Segurar Shift sustém… até acabar o fôlego
    g.step(inp({ ads: true, sprint: true }));
    expect(g.player.holding).toBe(true);
    for (let i = 0; i < 60 * SCOPE.breath + 6; i++) g.step(inp({ ads: true, sprint: true }));
    expect(g.player.holding).toBe(false);
    expect(g.player.breath).toBeLessThan(0.5);
  });

  it('a espingarda tem um padrão de recuo fixo (igual em duas rajadas)', () => {
    const spray = () => {
      const g = quiet();
      const y0 = g.player.yaw;
      const ys: number[] = [];
      for (let i = 0; i < 60; i++) { g.step(inp({ fire: true })); ys.push(g.player.yaw - y0); }
      return ys;
    };
    const a = spray(), b = spray();
    // Igual a menos de uma pequena variação aleatória
    const drift = (v: number[]) => Math.sign(v[v.length - 1] - v[20]);
    expect(drift(a)).toBe(drift(b));
  });
});

describe('Combate', () => {
  it('tiro de sniper na cabeça mata e conta como headshot', () => {
    const g = quiet();
    const pb = g.player.body;
    const bot = g.spawnBot(pb.x, pb.y, pb.z - 12);
    // Garante linha livre
    for (let z = Math.floor(pb.z) - 13; z < Math.floor(pb.z); z++) for (let y = G; y < G + 3; y++) g.world.set(Math.floor(pb.x), y, z, B.Air);
    g.player.current = 2;
    for (let i = 0; i < 40; i++) g.step(inp({ ads: true }));
    aimAt(g, bot.body.x, bot.body.y + 1.62, bot.body.z);
    const kills: boolean[] = [];
    g.events.on('kill', (e) => kills.push(e.head));
    g.step(inp({ ads: true, fire: true, firePressed: true }));
    expect(kills).toEqual([true]);
    expect(g.stats.headshots).toBe(1);
    expect(g.stats.score).toBeGreaterThan(0);
  });

  it('tiros nos blocos danificam-nos e partem caixotes', () => {
    const g = quiet();
    const pb = g.player.body;
    const x = Math.floor(pb.x), z = Math.floor(pb.z) - 3;
    g.world.set(x, G + 1, z, B.Crate);
    aimAt(g, x + 0.5, G + 1.5, z + 0.5);
    const broken: number[] = [];
    g.events.on('blockBroken', (e) => broken.push(e.id));
    g.player.current = 3; // pistola
    for (let i = 0; i < 400 && !broken.length; i++) {
      aimAt(g, x + 0.5, G + 1.5, z + 0.5);
      g.step(inp({ fire: true, firePressed: i % 12 === 0 }));
    }
    expect(broken).toEqual([B.Crate]);
  });

  it('granada destrói blocos e mata bots no raio', () => {
    const g = quiet();
    const pb = g.player.body;
    const x = Math.floor(pb.x) + 20, z = Math.floor(pb.z);
    g.world.fill(x - 1, G, z - 1, x + 1, G + 1, z + 1, B.Plaster);
    const bot = g.spawnBot(x + 0.5, G, z + 3.5);
    g.botsPassive = true;
    const broke: number[] = [];
    g.events.on('blockBroken', () => broke.push(1));
    g.explode(x + 0.5, G + 2.2, z + 0.5);
    expect(broke.length).toBeGreaterThan(4);
    expect(bot.alive).toBe(false);
    expect(g.player.health).toBe(PLAYER.maxHealth); // longe da explosão
  });

  it('granada lançada voa, ressalta e explode', () => {
    const g = quiet();
    const ex: number[] = [];
    g.events.on('explosion', () => ex.push(1));
    g.player.pitch = 0.3;
    g.step(inp({ grenade: true }));
    expect(g.player.grenades).toBe(GRENADE.start - 1);
    expect(g.grenades.length).toBe(1);
    for (let i = 0; i < 60 * 3; i++) g.step(inp());
    expect(ex.length).toBe(1);
  });

  it('o jogador regenera ao estilo dos FPS modernos e morre a 0', () => {
    const g = quiet();
    g.damagePlayer(60, 0, 0, 1);
    expect(g.player.health).toBe(40);
    for (let i = 0; i < 60 * 3; i++) g.step(inp());
    expect(g.player.health).toBe(40); // ainda à espera
    for (let i = 0; i < 60 * 4; i++) g.step(inp());
    expect(g.player.health).toBe(PLAYER.maxHealth);
    const deaths: number[] = [];
    g.events.on('death', () => deaths.push(1));
    g.damagePlayer(150, 0, 0, 2);
    expect(g.player.alive).toBe(false);
    expect(deaths).toEqual([1]);
  });
});

describe('Bots', () => {
  it('encontram o jogador pelo mapa (campo de fluxo + saltos)', () => {
    const g = quiet();
    g.botsPassive = true;
    const s = g.pickSpawn();
    const bot = g.spawnBot(s.x, s.y, s.z);
    const pb = g.player.body;
    let reached = false;
    for (let i = 0; i < 60 * 70 && !reached; i++) {
      g.step(inp());
      reached = bot.canSee && Math.hypot(bot.body.x - pb.x, bot.body.z - pb.z) < 25;
    }
    expect(reached).toBe(true);
  });

  it('chegam a um jogador no telhado (sobem as escadas)', () => {
    const g = quiet();
    g.botsPassive = true;
    const b = g.map.buildings.find((x) => x.floors >= 2)!;
    const cx = Math.floor((b.x0 + b.x1) / 2) + 0.5, cz = Math.floor((b.z0 + b.z1) / 2) + 0.5;
    const pb = g.player.body;
    pb.x = cx; pb.z = cz; pb.y = G + b.floors * 4;
    const s = g.pickSpawn();
    const bot = g.spawnBot(s.x, s.y, s.z);
    let onRoof = false;
    for (let i = 0; i < 60 * 120 && !onRoof; i++) {
      g.step(inp());
      onRoof = bot.body.y >= pb.y - 0.01 && Math.hypot(bot.body.x - pb.x, bot.body.z - pb.z) < 12;
    }
    expect(onRoof).toBe(true);
  });

  it('disparam quando veem o jogador e falham mais quando ele corre', () => {
    const g = quiet();
    const pb = g.player.body;
    const bot = g.spawnBot(pb.x, pb.y, pb.z - 10);
    for (let z = Math.floor(pb.z) - 11; z < Math.floor(pb.z); z++) for (let y = G; y < G + 3; y++) g.world.set(Math.floor(pb.x), y, z, B.Air);
    let shots = 0, hits = 0;
    g.events.on('botShot', (e) => { shots++; if (e.hitPlayer) hits++; });
    for (let i = 0; i < 60 * 6; i++) { g.step(inp()); g.player.health = 100; pb.x = bot.body.x; pb.z = bot.body.z + 10; }
    expect(bot.canSee).toBe(true);
    expect(shots).toBeGreaterThan(5);
    expect(hits).toBeGreaterThan(0);
    expect(hits).toBeLessThan(shots);
  });
});

describe('Diretor de combate', () => {
  it('só alguns disparam ao mesmo tempo, e recarregam depois do carregador', () => {
    const g = quiet();
    arena(g, 14);
    const pb = g.player.body;
    const bots = [0, 1, 2, 3, 4, 5].map((i) => g.spawnBot(pb.x + Math.cos(i) * 9, G, pb.z + Math.sin(i) * 9));
    let maxBurst = 0, reloads = 0;
    g.events.on('botReload', () => reloads++);
    for (let i = 0; i < 60 * 20; i++) {
      g.step(inp());
      g.player.health = 100; g.player.alive = true;
      maxBurst = Math.max(maxBurst, bots.filter((b) => b.alive && b.burst > 0).length);
    }
    expect(bots.every((b) => b.alive)).toBe(true);
    expect(maxBurst).toBeGreaterThan(0);
    expect(maxBurst).toBeLessThanOrEqual(BOT.maxShooters[0]);
    expect(reloads).toBeGreaterThan(0);
  });
});

describe('Vagas', () => {
  it('começam, fazem nascer inimigos longe e terminam quando todos morrem', () => {
    const g = new Game();
    g.reset(5);
    g.botsPassive = true;
    const starts: number[] = [];
    const clears: number[] = [];
    g.events.on('waveStart', (e) => starts.push(e.enemies));
    g.events.on('waveClear', (e) => clears.push(e.wave));
    for (let i = 0; i < 60 * 4; i++) g.step(inp());
    expect(starts).toEqual([4]);
    for (let i = 0; i < 60 * 4; i++) g.step(inp());
    const pb = g.player.body;
    expect(g.bots.length).toBe(4);
    for (const b of g.bots) expect(Math.hypot(b.body.x - pb.x, b.body.z - pb.z)).toBeGreaterThan(15);
    for (const b of g.bots) g.damageBot(b, 999, false, 'ar', false);
    g.step(inp());
    expect(clears).toEqual([1]);
    expect(g.stats.kills).toBe(4);
    expect(g.player.grenades).toBe(GRENADE.start + GRENADE.perWave);
  });

  it('caixas de munição dos inimigos repõem as reservas', () => {
    const g = quiet();
    const s = g.player.weapons[0];
    s.reserve = 0;
    const pb = g.player.body;
    g.pickups.push({ x: pb.x + 0.5, y: pb.y, z: pb.z, t: 0, alive: true });
    g.step(inp());
    expect(s.reserve).toBe(s.def.mag);
    expect(g.pickups.length).toBe(0);
  });
});
