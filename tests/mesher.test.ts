import { describe, expect, it } from 'vitest';
import { B } from '../src/world/blocks';
import { meshChunk } from '../src/world/Mesher';
import { World } from '../src/world/World';

describe('Mesher', () => {
  it('um bloco solto tem 6 faces e índices coerentes', () => {
    const w = new World(32, 16, 32);
    w.set(5, 6, 5, B.Brick);
    const m = meshChunk(w, 0, 0);
    expect(m.faces).toBe(6);
    expect(m.indices.length).toBe(36);
    expect(m.positions.length).toBe(6 * 4 * 3);
    expect(m.uvs.length).toBe(6 * 4 * 2);
    for (const i of m.indices) expect(i).toBeLessThan(24);
  });

  it('faces encostadas não são geradas', () => {
    const w = new World(32, 16, 32);
    w.set(5, 6, 5, B.Brick);
    w.set(6, 6, 5, B.Concrete);
    expect(meshChunk(w, 0, 0).faces).toBe(10);
  });

  it('chão plano: só a face de cima (bordas do mapa e base escondidas)', () => {
    const w = new World(32, 16, 32);
    w.fill(0, 0, 0, 31, 3, 31, B.Sand);
    const m = meshChunk(w, 0, 0);
    expect(m.faces).toBe(16 * 16);
    for (let i = 0; i < m.colors.length; i++) {
      expect(m.colors[i]).toBeGreaterThan(0);
      expect(m.colors[i]).toBeLessThanOrEqual(1.2);
    }
  });

  it('oclusão de ambiente escurece o chão junto a uma parede', () => {
    const w = new World(32, 16, 32);
    w.fill(0, 0, 0, 31, 3, 31, B.Sand);
    const open = meshChunk(w, 0, 0);
    w.set(8, 4, 8, B.Concrete);
    const m = meshChunk(w, 0, 0);
    // Soma das cores dos vértices de cima do chão desce com o bloco ao lado
    const sumTop = (d: typeof m) => {
      let s = 0;
      for (let v = 0; v < d.positions.length / 3; v++) if (d.positions[v * 3 + 1] === 4 && d.colors[v * 3 + 1] > 0) s += d.colors[v * 3 + 1];
      return s;
    };
    const avg = (d: typeof m) => sumTop(d) / (d.positions.length / 3);
    expect(avg(m)).toBeLessThan(avg(open));
  });
});
