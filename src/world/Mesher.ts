import { WORLD } from '../config';
import { BLOCKS } from './blocks';
import type { World } from './World';

export interface MeshData {
  positions: Float32Array;
  uvs: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
  faces: number;
}

/** Atlas 4 × 4 tiles. */
export const ATLAS_TILES = 4;

// Faces: normal, 4 cantos (ordem anti-horária vista de fora), luz direcional
interface Face { n: [number, number, number]; c: [number, number, number][]; shade: number; tile: 0 | 1 | 2 }
const FACES: Face[] = [
  { n: [0, 1, 0], c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], shade: 1.0, tile: 0 },
  { n: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], shade: 0.45, tile: 2 },
  { n: [1, 0, 0], c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], shade: 0.86, tile: 1 },
  { n: [-1, 0, 0], c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], shade: 0.62, tile: 1 },
  { n: [0, 0, 1], c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], shade: 0.74, tile: 1 },
  { n: [0, 0, -1], c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], shade: 0.7, tile: 1 },
];
// UV dos 4 cantos (u para a direita, v para cima)
const UV: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const AO_CURVE = [0.5, 0.68, 0.84, 1];

/** Luz do sol (quente) e da sombra/interior (fria), multiplicadas pelas texturas. */
const SUN = [1.08, 0.98, 0.86];
const SHADE = [0.62, 0.68, 0.8];

/**
 * Gera a malha de um chunk: só faces viradas para o ar, com oclusão de ambiente por vértice
 * (3 vizinhos por canto), sombreado por direção e "luz do céu" (células cobertas ficam mais
 * escuras e frias — interiores, debaixo de lajes). Função pura: testável sem GPU.
 */
export function meshChunk(w: World, cx: number, cz: number, heights?: Int16Array): MeshData {
  const C = WORLD.chunk;
  const x0 = cx * C, z0 = cz * C;
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const hm = heights ?? heightMap(w);
  const tileSize = 1 / ATLAS_TILES;
  const pad = 0.002;
  let faces = 0;
  const solid = (x: number, y: number, z: number) => (y < 0 ? true : w.get(x, y, z) !== 0);
  for (let y = 0; y < w.sy; y++) for (let z = z0; z < z0 + C && z < w.sz; z++) for (let x = x0; x < x0 + C && x < w.sx; x++) {
    const id = w.data[w.index(x, y, z)];
    if (!id) continue;
    const def = BLOCKS[id];
    for (const f of FACES) {
      const ax = x + f.n[0], ay = y + f.n[1], az = z + f.n[2];
      if (ay < 0) continue;
      // Faces viradas para fora do mapa não se veem (falésias)
      if (ax < 0 || az < 0 || ax >= w.sx || az >= w.sz) continue;
      if (solid(ax, ay, az)) continue;
      // Luz do céu: a célula de ar tem o céu por cima?
      const sky = ay > (hm[ax + az * w.sx] ?? -1) ? 1 : 0;
      const tile = def.tiles[f.tile];
      const tu = (tile % ATLAS_TILES) * tileSize, tv = 1 - (Math.floor(tile / ATLAS_TILES) + 1) * tileSize;
      const base = pos.length / 3;
      const ao: number[] = [];
      for (let k = 0; k < 4; k++) {
        const c = f.c[k];
        pos.push(x + c[0], y + c[1], z + c[2]);
        uv.push(tu + pad + UV[k][0] * (tileSize - 2 * pad), tv + pad + UV[k][1] * (tileSize - 2 * pad));
        // Oclusão: os dois vizinhos laterais e o canto, no plano da face
        const sx = c[0] * 2 - 1, sy = c[1] * 2 - 1, sz = c[2] * 2 - 1;
        let s1: boolean, s2: boolean, cr: boolean;
        if (f.n[1] !== 0) { s1 = solid(ax + sx, ay, az); s2 = solid(ax, ay, az + sz); cr = solid(ax + sx, ay, az + sz); }
        else if (f.n[0] !== 0) { s1 = solid(ax, ay + sy, az); s2 = solid(ax, ay, az + sz); cr = solid(ax, ay + sy, az + sz); }
        else { s1 = solid(ax + sx, ay, az); s2 = solid(ax, ay + sy, az); cr = solid(ax + sx, ay + sy, az); }
        const level = s1 && s2 ? 0 : 3 - (Number(s1) + Number(s2) + Number(cr));
        ao.push(level);
        const l = AO_CURVE[level] * f.shade;
        const light = sky ? SUN : SHADE;
        const k2 = sky ? 1 : 0.8;
        col.push(l * light[0] * k2, l * light[1] * k2, l * light[2] * k2);
      }
      // Diagonal do quad escolhida para a AO não fazer "riscas"
      if (ao[0] + ao[2] > ao[1] + ao[3]) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
      faces++;
    }
  }
  return {
    positions: new Float32Array(pos),
    uvs: new Float32Array(uv),
    colors: new Float32Array(col),
    indices: new Uint32Array(idx),
    faces,
  };
}

/** Altura do bloco sólido mais alto de cada coluna (para a luz do céu). */
export function heightMap(w: World, out?: Int16Array): Int16Array {
  const hm = out ?? new Int16Array(w.sx * w.sz);
  for (let z = 0; z < w.sz; z++) for (let x = 0; x < w.sx; x++) hm[x + z * w.sx] = w.topY(x, z);
  return hm;
}

/** Atualiza a altura de uma coluna depois de uma alteração. */
export function updateHeight(w: World, hm: Int16Array, x: number, z: number): void {
  if (x >= 0 && z >= 0 && x < w.sx && z < w.sz) hm[x + z * w.sx] = w.topY(x, z);
}
