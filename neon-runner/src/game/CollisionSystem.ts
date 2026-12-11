import { PLAYER, SCORE } from '../config';
import type { Credit, Hazard, Platform, PlayerState } from './types';

export function overlaps(
  ax0: number, ay0: number, ax1: number, ay1: number,
  bx0: number, by0: number, bx1: number, by1: number,
): boolean {
  return ax0 < bx1 && ax1 > bx0 && ay0 < by1 && ay1 > by0;
}

export type PlatformContact = 'none' | 'land' | 'ground' | 'wall';

export interface PlatformResult {
  contact: PlatformContact;
  top: number;
  impact: number;
  /** Plataforma de apoio (id), ou 0. */
  platformId: number;
}

/**
 * Colisões AABB contra plataformas (colunas sólidas do topo até ao infinito, como prédios).
 * - Aterragem por varrimento: a base estava acima do topo no passo anterior e agora está abaixo.
 * - Degraus menores que `stepTolerance` são subidos automaticamente.
 * - Qualquer outra interseção é um choque lateral (morte).
 * As plataformas estão ordenadas por x0.
 */
export class CollisionSystem {
  private readonly result: PlatformResult = { contact: 'none', top: 0, impact: 0, platformId: 0 };

  resolvePlatforms(p: PlayerState, platforms: readonly Platform[]): PlatformResult {
    const r = this.result;
    r.contact = 'none';
    r.top = 0;
    r.impact = 0;
    r.platformId = 0;
    let supportId = 0;
    const half = PLAYER.width / 2;
    const x0 = p.x - half;
    const x1 = p.x + half;
    const eps = 1e-6;

    let supportTop = -Infinity;
    let wall = false;

    for (let i = 0; i < platforms.length; i++) {
      const pl = platforms[i];
      if (pl.x0 >= x1) break; // ordenadas: as seguintes também estão à frente
      if (pl.x1 <= x0) continue;
      // Sobreposição horizontal com esta plataforma
      if (p.y >= pl.top - eps) {
        // Acima ou exatamente no topo
        continue;
      }
      if (p.prevY >= pl.top - eps && p.vy <= 0) {
        // Atravessou o topo neste passo → aterra
        if (pl.top > supportTop) { supportTop = pl.top; supportId = pl.id; }
        continue;
      }
      if (pl.top - p.y <= PLAYER.stepTolerance && p.vy <= 0) {
        if (pl.top > supportTop) { supportTop = pl.top; supportId = pl.id; }
        continue;
      }
      wall = true;
    }

    if (wall) {
      r.contact = 'wall';
      return r;
    }

    // Procurar apoio exato (a correr sobre um topo)
    if (supportTop === -Infinity && p.vy <= 0) {
      for (let i = 0; i < platforms.length; i++) {
        const pl = platforms[i];
        if (pl.x0 >= x1) break;
        if (pl.x1 <= x0) continue;
        if (Math.abs(p.y - pl.top) < 1e-4 && pl.top > supportTop) { supportTop = pl.top; supportId = pl.id; }
      }
    }

    if (supportTop > -Infinity) {
      r.contact = p.grounded ? 'ground' : 'land';
      r.top = supportTop;
      r.impact = -p.vy;
      r.platformId = supportId;
    }
    return r;
  }

  /** Devolve o primeiro perigo que interseta o jogador, ou null. */
  hitHazard(p: PlayerState, hazards: readonly Hazard[]): Hazard | null {
    const half = PLAYER.width / 2;
    const px0 = p.x - half, px1 = p.x + half, py0 = p.y, py1 = p.y + p.height;
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i];
      if (!h.alive) continue;
      const hw = h.w / 2;
      if (overlaps(px0, py0, px1, py1, h.x - hw, h.curY, h.x + hw, h.curY + h.h)) return h;
    }
    return null;
  }

  /** Recolhe créditos tocados (círculo vs caixa) e chama `onCollect` para cada um. */
  collectCredits(p: PlayerState, credits: readonly Credit[], onCollect: (c: Credit) => void): void {
    const half = PLAYER.width / 2;
    const rad = SCORE.creditRadius;
    const px0 = p.x - half, px1 = p.x + half, py0 = p.y, py1 = p.y + p.height;
    for (let i = 0; i < credits.length; i++) {
      const c = credits[i];
      if (c.collected) continue;
      const cx = Math.max(px0, Math.min(c.x, px1));
      const cy = Math.max(py0, Math.min(c.y, py1));
      const dx = c.x - cx, dy = c.y - cy;
      if (dx * dx + dy * dy <= rad * rad) {
        c.collected = true;
        onCollect(c);
      }
    }
  }
}
