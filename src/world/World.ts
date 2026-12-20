import { WORLD } from '../config';
import { B, BLOCKS } from './blocks';

/**
 * Mundo de blocos de tamanho fixo (128 × 40 × 128), guardado num Uint8Array.
 * Os chunks (16 × altura × 16) só servem para saber que malhas refazer quando um bloco muda.
 */
export class World {
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly data: Uint8Array;
  /** Dano acumulado por bloco (só para os que já levaram dano). */
  private readonly damage = new Map<number, number>();
  /** Chunks a remalhar: índice cx + cz * ncx. */
  readonly dirty = new Set<number>();
  readonly ncx: number;
  readonly ncz: number;

  constructor(sx = WORLD.sizeX, sy = WORLD.height, sz = WORLD.sizeZ) {
    this.sx = sx;
    this.sy = sy;
    this.sz = sz;
    this.data = new Uint8Array(sx * sy * sz);
    this.ncx = Math.ceil(sx / WORLD.chunk);
    this.ncz = Math.ceil(sz / WORLD.chunk);
  }

  inside(x: number, y: number, z: number): boolean {
    return x >= 0 && y >= 0 && z >= 0 && x < this.sx && y < this.sy && z < this.sz;
  }

  index(x: number, y: number, z: number): number {
    return x + this.sx * (z + this.sz * y);
  }

  /** Fora do mundo: abaixo = sólido (base), dos lados e acima = ar. */
  get(x: number, y: number, z: number): number {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    if (y < 0) return B.Bedrock;
    if (!this.inside(x, y, z)) return B.Air;
    return this.data[this.index(x, y, z)];
  }

  /** Paredes invisíveis nos limites horizontais (para a física). */
  solidAt(x: number, y: number, z: number): boolean {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    if (y < 0) return true;
    if (x < 0 || z < 0 || x >= this.sx || z >= this.sz) return true;
    if (y >= this.sy) return false;
    return this.data[this.index(x, y, z)] !== B.Air;
  }

  set(x: number, y: number, z: number, id: number): void {
    if (!this.inside(x, y, z)) return;
    const i = this.index(x, y, z);
    if (this.data[i] === id) return;
    this.data[i] = id;
    this.damage.delete(i);
    this.markDirty(x, z);
  }

  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, id: number): void {
    for (let y = Math.max(0, y0); y <= Math.min(this.sy - 1, y1); y++)
      for (let z = Math.max(0, z0); z <= Math.min(this.sz - 1, z1); z++)
        for (let x = Math.max(0, x0); x <= Math.min(this.sx - 1, x1); x++) this.data[this.index(x, y, z)] = id;
  }

  /** Marca o chunk do bloco e os vizinhos se estiver na borda (as faces visíveis mudam). */
  markDirty(x: number, z: number): void {
    const C = WORLD.chunk;
    const cx = Math.floor(x / C), cz = Math.floor(z / C);
    this.dirty.add(cx + cz * this.ncx);
    const lx = x - cx * C, lz = z - cz * C;
    if (lx === 0 && cx > 0) this.dirty.add(cx - 1 + cz * this.ncx);
    if (lx === C - 1 && cx < this.ncx - 1) this.dirty.add(cx + 1 + cz * this.ncx);
    if (lz === 0 && cz > 0) this.dirty.add(cx + (cz - 1) * this.ncx);
    if (lz === C - 1 && cz < this.ncz - 1) this.dirty.add(cx + (cz + 1) * this.ncx);
  }

  markAllDirty(): void {
    for (let i = 0; i < this.ncx * this.ncz; i++) this.dirty.add(i);
  }

  /** Aplica dano a um bloco. Devolve o id destruído, ou 0 se resistiu. */
  hit(x: number, y: number, z: number, amount: number): number {
    if (!this.inside(x, y, z)) return 0;
    const i = this.index(x, y, z);
    const id = this.data[i];
    if (id === B.Air) return 0;
    const hp = BLOCKS[id].hp;
    if (!Number.isFinite(hp)) return 0;
    const d = (this.damage.get(i) ?? 0) + amount;
    if (d >= hp) {
      this.set(x, y, z, B.Air);
      return id;
    }
    this.damage.set(i, d);
    return 0;
  }

  /** Altura do primeiro bloco sólido a contar de cima (topo + 1 = onde se pisa). */
  topY(x: number, z: number): number {
    for (let y = this.sy - 1; y >= 0; y--) if (this.get(x, y, z) !== B.Air) return y;
    return -1;
  }

  /** Pode estar de pé em (x, y, z) com 2 blocos livres? */
  standable(x: number, y: number, z: number): boolean {
    return this.solidAt(x, y - 1, z) && !this.solidAt(x, y, z) && !this.solidAt(x, y + 1, z) && this.inside(x, y, z);
  }
}
