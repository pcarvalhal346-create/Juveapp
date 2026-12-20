import * as THREE from 'three';
import { Random } from '../core/Random';
import { ATLAS_TILES } from '../world/Mesher';

const T = 16; // píxeis por tile

type RGB = [number, number, number];
const hex = (h: number): RGB => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const mul = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/**
 * Texturas próprias, desenhadas píxel a píxel (sem ficheiros): paleta de vila do deserto em
 * tons quentes — areia, reboco, tijolo, betão, asfalto, caixotes militares, sacos de areia.
 */
export function createAtlas(): THREE.CanvasTexture {
  const size = T * ATLAS_TILES;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const img = g.createImageData(size, size);
  const rng = new Random(1234);

  const put = (tile: number, x: number, y: number, c: RGB) => {
    const px = (tile % ATLAS_TILES) * T + x, py = Math.floor(tile / ATLAS_TILES) * T + y;
    const i = (py * size + px) * 4;
    img.data[i] = Math.max(0, Math.min(255, c[0]));
    img.data[i + 1] = Math.max(0, Math.min(255, c[1]));
    img.data[i + 2] = Math.max(0, Math.min(255, c[2]));
    img.data[i + 3] = 255;
  };
  const noise = (tile: number, base: number, amp: number, fn?: (x: number, y: number) => number) => {
    const b = hex(base);
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const k = 1 + (rng.next() - 0.5) * amp + (fn ? fn(x, y) : 0);
      put(tile, x, y, mul(b, k));
    }
  };

  // 0 base
  noise(0, 0x2a2622, 0.35);
  // 1 areia: grão fino e ondulações suaves
  noise(1, 0xd6b27a, 0.12, (x, y) => Math.sin((x + y * 0.6) * 0.9) * 0.03);
  // 2 terra batida: manchas e pedrinhas
  noise(2, 0x9a6f48, 0.18);
  for (let i = 0; i < 10; i++) put(2, rng.int(0, 15), rng.int(0, 15), hex(0x6e4c30));
  // 3 asfalto: escuro com pedra clara
  noise(3, 0x3b3b40, 0.2);
  for (let i = 0; i < 14; i++) put(3, rng.int(0, 15), rng.int(0, 15), hex(0x5c5c62));
  // 4 betão: liso com juntas a cada 8 px
  noise(4, 0xa19e96, 0.08, (x, y) => (x === 0 || y === 0 ? -0.18 : x === 8 && y > 8 ? -0.1 : 0));
  // 5 tijolo: fiadas desencontradas com argamassa
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const row = Math.floor(y / 4);
    const off = row % 2 ? 4 : 0;
    const mortar = y % 4 === 3 || (x + off) % 8 === 7;
    const tone = 1 + (rng.next() - 0.5) * 0.14 + (((x + off) >> 3) + row) % 3 * 0.04;
    put(5, x, y, mortar ? mul(hex(0xc9b8a0), 0.9 + rng.next() * 0.1) : mul(hex(0x9e4a33), tone));
  }
  // 6 reboco: claro, manchado, com uma fissura
  noise(6, 0xe0cda4, 0.07, (x, y) => (Math.sin(x * 0.5) + Math.cos(y * 0.4)) * 0.025);
  for (let i = 0; i < 6; i++) put(6, 3 + i, 9 + (i % 3 === 0 ? 1 : 0), hex(0xa8946e));
  // 7 madeira: tábuas horizontais
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const plank = Math.floor(y / 4);
    const edge = y % 4 === 0;
    const grain = Math.sin(x * 0.8 + plank * 3) * 0.06;
    put(7, x, y, edge ? hex(0x5a3c22) : mul(hex(0x8c6239), 1 + grain + (rng.next() - 0.5) * 0.1 + (plank % 2) * 0.05));
  }
  // 8 metal de contentor: nervuras verticais, azul-acinzentado
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const rib = x % 4 === 0 ? 0.78 : x % 4 === 1 ? 1.12 : 1;
    const rust = rng.chance(0.04) ? 0.8 : 1;
    put(8, x, y, mul(hex(0x5f7480), rib * rust * (1 + (rng.next() - 0.5) * 0.05)));
  }
  // 9 caixote (topo): verde-oliva com moldura
  // 10 caixote (lado): moldura, travessa diagonal e faixa amarela de aviso
  for (const tile of [9, 10]) for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const frame = x < 2 || y < 2 || x > 13 || y > 13;
    const diag = tile === 10 && Math.abs(x - y) < 2;
    let c = mul(hex(0x5c6b3a), 1 + (rng.next() - 0.5) * 0.1);
    if (frame || diag) c = mul(hex(0x4a5630), 0.95);
    if (tile === 10 && !frame && y >= 6 && y <= 7 && !diag) c = hex(0xc9a227);
    put(tile, x, y, c);
  }
  // 11 sacos de areia: almofadas arredondadas em fiadas
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const row = Math.floor(y / 5);
    const off = row % 2 ? 4 : 0;
    const lx = (x + off) % 8, ly = y % 5;
    const round = 1 - (Math.abs(lx - 3.5) / 4) ** 2 * 0.3 - (Math.abs(ly - 2) / 2.5) ** 2 * 0.25;
    const seam = lx === 7 || ly === 4;
    put(11, x, y, seam ? hex(0x7a6440) : mul(hex(0xb89a66), round * (1 + (rng.next() - 0.5) * 0.08)));
  }
  // 12 rocha: camadas estratificadas
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const band = Math.sin(y * 0.9 + Math.sin(x * 0.4) * 1.5) * 0.08;
    put(12, x, y, mul(hex(0x9a8468), 1 + band + (rng.next() - 0.5) * 0.12));
  }
  // 13 telhas de barro
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const ly = y % 4, lx = (x + (Math.floor(y / 4) % 2) * 2) % 4;
    const k = ly === 3 ? 0.7 : 1 - lx * 0.05;
    put(13, x, y, mul(hex(0xb0563a), k * (1 + (rng.next() - 0.5) * 0.08)));
  }
  // 14 entulho: pedaços de várias cores
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const pick = [0x8b847a, 0x9e4a33, 0xa19e96, 0x6e665c][(Math.floor(x / 3) * 7 + Math.floor(y / 3) * 3) % 4];
    put(14, x, y, mul(hex(pick), 0.85 + rng.next() * 0.3));
  }
  // 15 asfalto com faixa amarela
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const stripe = x >= 6 && x <= 9;
    put(15, x, y, stripe ? mul(hex(0xd9b02a), 0.9 + rng.next() * 0.15) : mul(hex(0x3b3b40), 1 + (rng.next() - 0.5) * 0.2));
  }

  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
