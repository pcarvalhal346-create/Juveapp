import type { World } from './World';

export interface VoxelHit {
  x: number;
  y: number;
  z: number;
  /** Normal da face atingida. */
  nx: number;
  ny: number;
  nz: number;
  dist: number;
  id: number;
}

/**
 * Raio contra blocos (DDA de Amanatides & Woo): visita exatamente as células atravessadas.
 * `dir` tem de estar normalizado. Devolve null se não bater em nada até `maxDist`.
 */
export function raycastVoxels(w: World, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number, out?: VoxelHit): VoxelHit | null {
  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
  const tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tdy = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  const tdz = dz !== 0 ? Math.abs(1 / dz) : Infinity;
  let tmx = dx !== 0 ? (dx > 0 ? x + 1 - ox : ox - x) * tdx : Infinity;
  let tmy = dy !== 0 ? (dy > 0 ? y + 1 - oy : oy - y) * tdy : Infinity;
  let tmz = dz !== 0 ? (dz > 0 ? z + 1 - oz : oz - z) * tdz : Infinity;
  let nx = 0, ny = 0, nz = 0, t = 0;
  // A origem dentro de um bloco conta como impacto imediato
  for (let i = 0; i < 1024; i++) {
    const id = w.get(x, y, z);
    if (id !== 0) {
      const o = out ?? ({} as VoxelHit);
      o.x = x; o.y = y; o.z = z; o.nx = nx; o.ny = ny; o.nz = nz; o.dist = t; o.id = id;
      return o;
    }
    if (tmx < tmy && tmx < tmz) {
      t = tmx; tmx += tdx; x += stepX; nx = -stepX; ny = 0; nz = 0;
    } else if (tmy < tmz) {
      t = tmy; tmy += tdy; y += stepY; nx = 0; ny = -stepY; nz = 0;
    } else {
      t = tmz; tmz += tdz; z += stepZ; nx = 0; ny = 0; nz = -stepZ;
    }
    if (t > maxDist) return null;
    if (y >= w.sy && dy >= 0) return null;
    if ((x < -1 || x > w.sx || z < -1 || z > w.sz) ) return null;
  }
  return null;
}

/** Linha de visão livre entre dois pontos? */
export function lineOfSight(w: World, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const d = Math.hypot(dx, dy, dz);
  if (d < 1e-6) return true;
  return raycastVoxels(w, ax, ay, az, dx / d, dy / d, dz / d, d) === null;
}

/** Raio contra uma caixa (slab). Devolve a distância de entrada ou -1. */
export function rayAabb(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): number {
  let tmin = -Infinity, tmax = Infinity;
  const axis = (o: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
    let t1 = (lo - o) / d, t2 = (hi - o) / d;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    return tmin <= tmax;
  };
  if (!axis(ox, dx, minX, maxX) || !axis(oy, dy, minY, maxY) || !axis(oz, dz, minZ, maxZ)) return -1;
  if (tmax < 0) return -1;
  return Math.max(0, tmin);
}
