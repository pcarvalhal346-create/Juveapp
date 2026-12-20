import { describe, expect, it } from 'vitest';
import { PLAYER, WORLD } from '../src/config';
import { NavField } from '../src/game/Nav';
import { makeBody, moveBody } from '../src/game/Physics';
import { B } from '../src/world/blocks';
import { generateMap } from '../src/world/MapGen';
import { lineOfSight, rayAabb, raycastVoxels } from '../src/world/Raycast';
import { World } from '../src/world/World';

const G = WORLD.ground;

function flat(): World {
  const w = new World(32, 16, 32);
  w.fill(0, 0, 0, 31, G - 1, 31, B.Sand);
  return w;
}

describe('World', () => {
  it('guarda blocos, trata o exterior e marca chunks a refazer', () => {
    const w = flat();
    w.dirty.clear();
    expect(w.get(3, G - 1, 3)).toBe(B.Sand);
    expect(w.get(3, -1, 3)).toBe(B.Bedrock);
    expect(w.get(-1, 5, 3)).toBe(B.Air);
    expect(w.solidAt(-1, 5, 3)).toBe(true); // parede invisível nos limites
    w.set(15, G, 3, B.Brick);
    expect([...w.dirty].sort()).toEqual([0, 1]); // na borda do chunk: o vizinho também
  });

  it('blocos acumulam dano e partem; a rocha é indestrutível', () => {
    const w = flat();
    w.set(5, G, 5, B.Crate);
    expect(w.hit(5, G, 5, 30)).toBe(0);
    expect(w.hit(5, G, 5, 31)).toBe(B.Crate);
    expect(w.get(5, G, 5)).toBe(B.Air);
    w.set(6, G, 5, B.Rock);
    expect(w.hit(6, G, 5, 1e9)).toBe(0);
  });
});

describe('Raycast', () => {
  it('DDA acerta o bloco certo com a normal certa', () => {
    const w = flat();
    w.set(10, G + 1, 5, B.Concrete);
    const h = raycastVoxels(w, 2.5, G + 1.5, 5.5, 1, 0, 0, 50)!;
    expect([h.x, h.y, h.z, h.nx]).toEqual([10, G + 1, 5, -1]);
    expect(h.dist).toBeCloseTo(7.5, 5);
    const down = raycastVoxels(w, 2.5, G + 3, 2.5, 0, -1, 0, 50)!;
    expect([down.y, down.ny]).toEqual([G - 1, 1]);
    expect(raycastVoxels(w, 2.5, G + 3, 2.5, 0, 1, 0, 50)).toBeNull();
  });

  it('linha de visão e raio contra caixa', () => {
    const w = flat();
    expect(lineOfSight(w, 2, G + 1, 2, 20, G + 1, 2)).toBe(true);
    w.set(10, G + 1, 2, B.Brick);
    expect(lineOfSight(w, 2, G + 1.5, 2.5, 20, G + 1.5, 2.5)).toBe(false);
    expect(rayAabb(0, 0, 0, 1, 0, 0, 2, -1, -1, 3, 1, 1)).toBeCloseTo(2);
    expect(rayAabb(0, 0, 0, -1, 0, 0, 2, -1, -1, 3, 1, 1)).toBe(-1);
  });
});

describe('Física', () => {
  it('cai e assenta no chão; as paredes param o corpo', () => {
    const w = flat();
    const b = makeBody(5.5, G + 3, 5.5, PLAYER.width, PLAYER.height);
    for (let i = 0; i < 120; i++) { b.vy -= PLAYER.gravity / 60; moveBody(w, b, 1 / 60); }
    expect(b.y).toBeCloseTo(G, 5);
    expect(b.onGround).toBe(true);
    w.fill(8, G, 0, 8, G + 3, 31, B.Brick);
    for (let i = 0; i < 120; i++) { b.vx = 5; b.vy -= PLAYER.gravity / 60; moveBody(w, b, 1 / 60); }
    expect(b.x).toBeLessThan(8 - PLAYER.width / 2 + 0.01);
    expect(b.blocked).toBe(true);
  });

  it('o salto sobe 1 bloco mas não 2', () => {
    const jumpTo = (h: number) => {
      const w = flat();
      w.fill(8, G, 0, 31, G + h - 1, 31, B.Concrete);
      const b = makeBody(6.5, G, 5.5, PLAYER.width, PLAYER.height);
      b.onGround = true;
      b.vy = PLAYER.jump;
      for (let i = 0; i < 90; i++) { b.vx = 4; b.vy -= PLAYER.gravity / 60; moveBody(w, b, 1 / 60); }
      return b.y;
    };
    expect(jumpTo(1)).toBeCloseTo(G + 1, 4);
    expect(jumpTo(2)).toBeCloseTo(G, 4);
  });
});

describe('Mapa', () => {
  const map = generateMap(7);
  const w = map.world;

  it('é determinístico e fechado por falésias indestrutíveis', () => {
    expect(generateMap(7).world.data).toEqual(w.data);
    expect(generateMap(8).world.data).not.toEqual(w.data);
    for (let i = 0; i < w.sx; i += 9) {
      expect(w.get(i, G + 5, 0)).toBe(B.Rock);
      expect(w.get(0, G + 5, i)).toBe(B.Rock);
    }
  });

  it('pontos de nascimento livres e alcançáveis pelos bots', () => {
    expect(w.standable(Math.floor(map.playerSpawn.x), map.playerSpawn.y, Math.floor(map.playerSpawn.z))).toBe(true);
    expect(map.enemySpawns.length).toBeGreaterThanOrEqual(8);
    const nav = new NavField(w);
    expect(nav.build(map.playerSpawn.x, map.playerSpawn.y, map.playerSpawn.z)).toBe(true);
    for (const s of map.enemySpawns) expect(nav.distAt(Math.floor(s.x), s.y, Math.floor(s.z))).toBeGreaterThan(0);
  });

  it('todos os telhados se alcançam a pé (escadas interiores)', () => {
    const nav = new NavField(w);
    nav.build(map.playerSpawn.x, map.playerSpawn.y, map.playerSpawn.z);
    expect(map.buildings.length).toBeGreaterThan(8);
    for (const b of map.buildings) {
      const roofY = G + b.floors * 4;
      const cx = Math.floor((b.x0 + b.x1) / 2), cz = Math.floor((b.z0 + b.z1) / 2);
      expect(w.standable(cx, roofY, cz)).toBe(true);
      // A partir do telhado há caminho até ao jogador
      expect(nav.distAt(cx, roofY, cz), `edifício ${b.x0},${b.z0} (${b.floors} andares)`).toBeGreaterThan(0);
    }
  });
});
