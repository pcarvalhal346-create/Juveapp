import type { World } from '../world/World';

const DIRS: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * Campo de fluxo para os bots: BFS a partir da célula do alvo sobre as células onde se pode
 * estar de pé (bloco por baixo, dois livres). Movimentos: andar, subir 1 bloco a saltar
 * (com espaço para a cabeça) e cair até 3 blocos. Cada bot desce o gradiente de distância.
 */
export class NavField {
  readonly dist: Int16Array;
  private queue: Int32Array;
  private tx = -1;
  private ty = -1;
  private tz = -1;

  constructor(private readonly w: World) {
    this.dist = new Int16Array(w.sx * w.sy * w.sz).fill(-1);
    this.queue = new Int32Array(w.sx * w.sy * w.sz);
  }

  /** Célula de pé mais próxima por baixo de uma posição (o alvo pode estar no ar). */
  cellBelow(x: number, y: number, z: number): [number, number, number] | null {
    const cx = Math.floor(x), cz = Math.floor(z);
    let cy = Math.floor(y + 0.05);
    for (let i = 0; i < 8 && cy > 0; i++, cy--) if (this.w.standable(cx, cy, cz)) return [cx, cy, cz];
    return null;
  }

  /** Pode ir de p (px,py,pz) para a coluna vizinha c ficando em cy? */
  canMove(px: number, py: number, pz: number, cx: number, cy: number, cz: number): boolean {
    const w = this.w;
    if (!w.standable(cx, cy, cz)) return false;
    const dy = cy - py;
    if (dy === 1) return !w.solidAt(px, py + 2, pz); // salto: espaço para a cabeça
    if (dy === 0) return true;
    if (dy < 0 && dy >= -3) {
      // Cai: a coluna de destino tem de estar livre desde a altura de partida
      for (let y = cy; y <= py + 1; y++) if (w.solidAt(cx, y, cz)) return false;
      return true;
    }
    return false;
  }

  /** Recalcula a partir do alvo. Devolve false se o alvo não está numa célula válida. */
  build(x: number, y: number, z: number, maxDist = 400): boolean {
    const c = this.cellBelow(x, y, z);
    if (!c) return false;
    const [tx, ty, tz] = c;
    if (tx === this.tx && ty === this.ty && tz === this.tz) return true;
    this.tx = tx; this.ty = ty; this.tz = tz;
    const w = this.w;
    const dist = this.dist;
    dist.fill(-1);
    const q = this.queue;
    let head = 0, tail = 0;
    const start = w.index(tx, ty, tz);
    dist[start] = 0;
    q[tail++] = start;
    const sxz = w.sx * w.sz;
    while (head < tail) {
      const i = q[head++];
      const d = dist[i];
      if (d >= maxDist) continue;
      const cy = Math.floor(i / sxz);
      const rem = i - cy * sxz;
      const cz = Math.floor(rem / w.sx);
      const cx = rem - cz * w.sx;
      // Predecessores: células vizinhas de onde se consegue chegar a c
      for (const [dx, dz] of DIRS) {
        const px = cx + dx, pz = cz + dz;
        if (px < 0 || pz < 0 || px >= w.sx || pz >= w.sz) continue;
        for (let py = cy - 1; py <= cy + 3; py++) {
          if (py <= 0 || py >= w.sy - 1) continue;
          const pi = w.index(px, py, pz);
          if (dist[pi] !== -1) continue;
          if (!this.canMove(px, py, pz, cx, cy, cz)) continue;
          dist[pi] = d + 1;
          q[tail++] = pi;
        }
      }
    }
    return true;
  }

  /** Distância (em passos) de uma célula ao alvo; -1 = inalcançável. */
  distAt(x: number, y: number, z: number): number {
    if (!this.w.inside(x, y, z)) return -1;
    return this.dist[this.w.index(x, y, z)];
  }

  /** Próxima célula a seguir a partir de (x,y,z), ou null se já está no alvo/inalcançável. */
  next(x: number, y: number, z: number): [number, number, number] | null {
    const here = this.distAt(x, y, z);
    if (here <= 0) return null;
    let best: [number, number, number] | null = null;
    let bd = here;
    for (const [dx, dz] of DIRS) {
      const nx = x + dx, nz = z + dz;
      for (let ny = y + 1; ny >= y - 3; ny--) {
        const d = this.distAt(nx, ny, nz);
        if (d >= 0 && d < bd && this.canMove(x, y, z, nx, ny, nz)) {
          bd = d;
          best = [nx, ny, nz];
        }
      }
    }
    return best;
  }

  invalidate(): void {
    this.tx = this.ty = this.tz = -1;
  }
}
