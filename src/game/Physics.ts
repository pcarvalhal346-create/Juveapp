import type { World } from '../world/World';

/** Corpo com caixa alinhada aos eixos: posição = centro dos pés. */
export interface Body {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  hw: number; // meia largura
  h: number; // altura
  onGround: boolean;
  /** Bateu numa parede neste passo (para os bots saltarem). */
  blocked: boolean;
}

export const makeBody = (x: number, y: number, z: number, width: number, height: number): Body => ({
  x, y, z, vx: 0, vy: 0, vz: 0, hw: width / 2, h: height, onGround: false, blocked: false,
});

const EPS = 1e-4;

function overlaps(w: World, b: Body, x: number, y: number, z: number): boolean {
  const x0 = Math.floor(x - b.hw + EPS), x1 = Math.floor(x + b.hw - EPS);
  const y0 = Math.floor(y + EPS), y1 = Math.floor(y + b.h - EPS);
  const z0 = Math.floor(z - b.hw + EPS), z1 = Math.floor(z + b.hw - EPS);
  for (let yy = y0; yy <= y1; yy++) for (let zz = z0; zz <= z1; zz++) for (let xx = x0; xx <= x1; xx++) {
    if (w.solidAt(xx, yy, zz)) return true;
  }
  return false;
}

/** Há espaço para o corpo com esta altura nesta posição? */
export function fits(w: World, b: Body, height: number): boolean {
  const h = b.h;
  b.h = height;
  const ok = !overlaps(w, b, b.x, b.y, b.z);
  b.h = h;
  return ok;
}

/**
 * Move o corpo eixo a eixo contra os blocos (sem atravessar: sub-passos de no máximo 0.4 m).
 * A gravidade é aplicada por quem chama.
 */
export function moveBody(w: World, b: Body, dt: number): void {
  b.blocked = false;
  const total = Math.max(Math.abs(b.vx), Math.abs(b.vy), Math.abs(b.vz)) * dt;
  const n = Math.max(1, Math.ceil(total / 0.4));
  const sdt = dt / n;
  let ground = false;
  for (let i = 0; i < n; i++) {
    // Y
    let ny = b.y + b.vy * sdt;
    if (overlaps(w, b, b.x, ny, b.z)) {
      if (b.vy < 0) { ny = Math.floor(ny + EPS) + 1; ground = true; }
      else ny = Math.ceil(ny + b.h - EPS) - 1 - b.h;
      if (overlaps(w, b, b.x, ny, b.z)) ny = b.y;
      b.vy = 0;
    }
    b.y = ny;
    // X
    let nx = b.x + b.vx * sdt;
    if (overlaps(w, b, nx, b.y, b.z)) {
      nx = b.vx > 0 ? Math.floor(nx + b.hw) - b.hw - EPS : Math.floor(nx - b.hw) + 1 + b.hw + EPS;
      if (overlaps(w, b, nx, b.y, b.z)) nx = b.x;
      b.vx = 0;
      b.blocked = true;
    }
    b.x = nx;
    // Z
    let nz = b.z + b.vz * sdt;
    if (overlaps(w, b, b.x, b.y, nz)) {
      nz = b.vz > 0 ? Math.floor(nz + b.hw) - b.hw - EPS : Math.floor(nz - b.hw) + 1 + b.hw + EPS;
      if (overlaps(w, b, b.x, b.y, nz)) nz = b.z;
      b.vz = 0;
      b.blocked = true;
    }
    b.z = nz;
  }
  // Apoio: um pouco abaixo dos pés há bloco?
  b.onGround = ground || (b.vy <= 0 && overlaps(w, b, b.x, b.y - 0.02, b.z));
}
