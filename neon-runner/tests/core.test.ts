import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../src/core/EventBus';
import { FixedTimestep } from '../src/core/FixedTimestep';
import { ObjectPool } from '../src/core/ObjectPool';
import { Random } from '../src/core/Random';

describe('FixedTimestep', () => {
  it('corre o mesmo número de passos independentemente da taxa de frames', () => {
    const a = new FixedTimestep(1 / 120, 100, 1);
    const b = new FixedTimestep(1 / 120, 100, 1);
    let sa = 0, sb = 0;
    for (let i = 0; i < 60; i++) sa += a.advance(1 / 60);
    for (let i = 0; i < 144; i++) sb += b.advance(1 / 144);
    expect(sa).toBe(120);
    expect(Math.abs(sb - 120)).toBeLessThanOrEqual(1);
  });

  it('acumula frações e expõe alfa de interpolação', () => {
    const t = new FixedTimestep(0.01, 10, 1);
    expect(t.advance(0.015)).toBe(1);
    expect(t.alpha).toBeCloseTo(0.5, 5);
    expect(t.advance(0.005)).toBe(1);
    expect(t.alpha).toBeCloseTo(0, 5);
  });

  it('limita passos por frame e o frame máximo (anti spiral of death)', () => {
    const t = new FixedTimestep(0.01, 5, 0.1);
    expect(t.advance(10)).toBe(5);
    expect(t.droppedTime).toBeGreaterThan(0);
    expect(t.advance(0)).toBe(0);
    expect(t.advance(-1)).toBe(0);
  });
});

describe('EventBus', () => {
  it('emite para os subscritores e permite cancelar', () => {
    const bus = new EventBus<{ hit: { n: number } }>();
    const fn = vi.fn();
    const off = bus.on('hit', fn);
    bus.emit('hit', { n: 1 });
    off();
    bus.emit('hit', { n: 2 });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith({ n: 1 });
  });
});

describe('ObjectPool', () => {
  it('reutiliza objetos e nunca ultrapassa a capacidade', () => {
    let created = 0;
    const pool = new ObjectPool(() => ({ id: created++, v: 0 }), 3, (o) => { o.v = 0; });
    const a = pool.acquire()!;
    const b = pool.acquire()!;
    pool.acquire();
    expect(pool.acquire()).toBeNull();
    expect(created).toBe(3);
    a.v = 9;
    pool.release(a);
    expect(a.v).toBe(0);
    expect(pool.size).toBe(2);
    const c = pool.acquire()!;
    expect(c).toBe(a);
    pool.releaseAll();
    expect(pool.size).toBe(0);
    expect(pool.available).toBe(3);
    expect(b).toBeDefined();
  });
});

describe('Random', () => {
  it('é determinístico para a mesma semente', () => {
    const a = new Random(42), b = new Random(42), c = new Random(43);
    const sa = Array.from({ length: 5 }, () => a.next());
    const sb = Array.from({ length: 5 }, () => b.next());
    const sc = Array.from({ length: 5 }, () => c.next());
    expect(sa).toEqual(sb);
    expect(sa).not.toEqual(sc);
    for (const v of sa) expect(v).toBeGreaterThanOrEqual(0), expect(v).toBeLessThan(1);
  });

  it('a escolha ponderada ignora pesos nulos', () => {
    const r = new Random(7);
    for (let i = 0; i < 200; i++) expect(r.weighted(['a', 'b', 'c'], [0, 1, 0])).toBe('b');
  });

  it('int respeita os limites inclusivos', () => {
    const r = new Random(3);
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) seen.add(r.int(2, 4));
    expect([...seen].sort()).toEqual([2, 3, 4]);
  });
});
