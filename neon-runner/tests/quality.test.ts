import { describe, expect, it, vi } from 'vitest';
import { QualityManager } from '../src/render/QualityManager';

const run = (q: QualityManager, fps: number, seconds: number) => {
  let changed = false;
  for (let t = 0; t < seconds; t += 1 / fps) changed = q.sample(1 / fps) || changed;
  return changed;
};

describe('QualityManager', () => {
  it('desce de qualidade quando o FPS cai abaixo de 50', () => {
    const cb = vi.fn();
    const q = new QualityManager('auto', cb, 'high');
    run(q, 35, 3);
    expect(q.tier).toBe('medium');
    expect(cb).toHaveBeenCalledWith(expect.objectContaining({ tier: 'medium' }));
    run(q, 35, 6);
    expect(q.tier).toBe('low');
  });

  it('sobe com folga sustentada, mas no máximo duas vezes', () => {
    const q = new QualityManager('auto', () => undefined, 'low');
    run(q, 60, 14);
    expect(q.tier).toBe('medium');
    run(q, 60, 14);
    expect(q.tier).toBe('high');
    run(q, 30, 6);
    expect(q.tier).not.toBe('high');
    run(q, 60, 40);
    // não volta a subir infinitamente (evita oscilação)
    expect(['low', 'medium']).toContain(q.tier);
  });

  it('em modo manual nunca muda sozinho', () => {
    const q = new QualityManager('high', () => undefined);
    run(q, 20, 10);
    expect(q.tier).toBe('high');
    q.setMode('low');
    expect(q.tier).toBe('low');
    run(q, 60, 30);
    expect(q.tier).toBe('low');
  });

  it('ignora frames gigantes (separador em segundo plano)', () => {
    const q = new QualityManager('auto', () => undefined, 'high');
    for (let i = 0; i < 20; i++) q.sample(1);
    expect(q.tier).toBe('high');
  });

  it('os perfis reduzem custo de forma monótona', async () => {
    const { PROFILES } = await import('../src/render/QualityManager');
    expect(PROFILES.high.maxPixelRatio).toBeGreaterThan(PROFILES.medium.maxPixelRatio);
    expect(PROFILES.medium.maxPixelRatio).toBeGreaterThan(PROFILES.low.maxPixelRatio);
    expect(PROFILES.low.bloom).toBe(false);
    expect(PROFILES.low.particleDensity).toBeLessThan(PROFILES.high.particleDensity);
  });
});
