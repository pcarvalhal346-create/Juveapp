import { WORLD } from '../config';
import { Random } from '../core/Random';
import { B } from './blocks';
import { World } from './World';

export interface Building {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  floors: number;
}

export interface MapInfo {
  world: World;
  buildings: Building[];
  /** Pontos de nascimento do jogador (centro) e dos inimigos (periferia). */
  playerSpawn: { x: number; y: number; z: number };
  enemySpawns: { x: number; y: number; z: number }[];
}

const G = WORLD.ground; // primeiro y livre ao nível do chão
const STOREY = 4;
const BORDER = 7;
const ROADS = [30, 62, 94];
const ROAD_W = 5;

/**
 * Gera uma vila do deserto: falésias de rocha à volta, ruas de asfalto em grelha, edifícios de
 * 1–3 andares com janelas, portas e escadas interiores até ao telhado, e cobertura (sacos de
 * areia, caixotes, contentores). Determinístico pela semente.
 */
export function generateMap(seed = 1): MapInfo {
  const rng = new Random(seed);
  const w = new World();
  const { sx, sz } = w;

  // Base e terreno
  w.fill(0, 0, 0, sx - 1, 0, sz - 1, B.Bedrock);
  w.fill(0, 1, 0, sx - 1, G - 2, sz - 1, B.Earth);
  w.fill(0, G - 1, 0, sx - 1, G - 1, sz - 1, B.Sand);
  // Manchas de terra batida
  for (let i = 0; i < 40; i++) {
    const cx = rng.int(0, sx - 1), cz = rng.int(0, sz - 1), r = rng.int(2, 5);
    for (let z = cz - r; z <= cz + r; z++) for (let x = cx - r; x <= cx + r; x++) {
      if ((x - cx) ** 2 + (z - cz) ** 2 <= r * r + rng.int(-2, 2)) w.set(x, G - 1, z, B.Earth);
    }
  }

  // Falésias em volta (indestrutíveis) com altura irregular
  for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++) {
    const d = Math.min(x, z, sx - 1 - x, sz - 1 - z);
    if (d >= BORDER) continue;
    const n = Math.sin(x * 0.31 + z * 0.17) * 1.6 + Math.sin(x * 0.07 - z * 0.23) * 2.2 + rng.range(-0.6, 0.6);
    const h = Math.round(G + 7 + (BORDER - d) * 0.9 + n);
    w.fill(x, G, z, x, h, z, B.Rock);
  }

  // Ruas
  for (let z = BORDER; z < sz - BORDER; z++) for (let x = BORDER; x < sx - BORDER; x++) {
    const rx = ROADS.find((r) => x >= r && x < r + ROAD_W);
    const rz = ROADS.find((r) => z >= r && z < r + ROAD_W);
    if (rx === undefined && rz === undefined) continue;
    let id = B.Asphalt;
    // Linha central tracejada
    if (rx !== undefined && rz === undefined && x === rx + 2 && z % 4 < 2) id = B.Stripe;
    if (rz !== undefined && rx === undefined && z === rz + 2 && x % 4 < 2) id = B.Stripe;
    w.set(x, G - 1, z, id);
  }

  // Quarteirões entre ruas
  const edges = [BORDER, ...ROADS.flatMap((r) => [r, r + ROAD_W]), sx - BORDER];
  const spans: [number, number][] = [];
  for (let i = 0; i < edges.length; i += 2) spans.push([edges[i] + 1, edges[i + 1] - 2]);
  const buildings: Building[] = [];
  const center = Math.floor(spans.length / 2);
  for (let bz = 0; bz < spans.length; bz++) for (let bx = 0; bx < spans.length; bx++) {
    const [x0, x1] = spans[bx];
    const [z0, z1] = spans[bz];
    // A praça central fica aberta (nascimento do jogador)
    if (bx === center - 1 && bz === center - 1) {
      plaza(w, rng, x0, z0, x1, z1);
      continue;
    }
    block(w, rng, x0, z0, x1, z1, buildings);
  }

  // Cobertura nas ruas
  for (let i = 0; i < 26; i++) {
    const r = rng.pick(ROADS);
    const along = rng.int(BORDER + 3, sx - BORDER - 4);
    const horizontal = rng.chance(0.5);
    const x = horizontal ? along : r + rng.int(0, ROAD_W - 1);
    const z = horizontal ? r + rng.int(0, ROAD_W - 1) : along;
    cover(w, rng, x, z);
  }

  const pc = Math.floor((spans[center - 1][0] + spans[center - 1][1]) / 2);
  const playerSpawn = findStand(w, pc + 3, pc + 3) ?? { x: sx / 2, y: G, z: sz / 2 };
  const enemySpawns: MapInfo['enemySpawns'] = [];
  for (const r of ROADS) {
    for (const along of [BORDER + 2, sx - BORDER - 3]) {
      const a = findStand(w, along, r + 2);
      const b = findStand(w, r + 2, along);
      if (a) enemySpawns.push(a);
      if (b) enemySpawns.push(b);
    }
  }
  w.markAllDirty();
  return { world: w, buildings, playerSpawn, enemySpawns };
}

function findStand(w: World, x: number, z: number): { x: number; y: number; z: number } | null {
  for (let r = 0; r < 6; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    const cx = x + dx, cz = z + dz;
    if (w.standable(cx, G, cz)) return { x: cx + 0.5, y: G, z: cz + 0.5 };
  }
  return null;
}

function plaza(w: World, rng: Random, x0: number, z0: number, x1: number, z1: number): void {
  w.fill(x0, G - 1, z0, x1, G - 1, z1, B.Concrete);
  const cx = Math.floor((x0 + x1) / 2), cz = Math.floor((z0 + z1) / 2);
  // Fonte seca no meio e sacos de areia em volta
  w.fill(cx - 1, G, cz - 1, cx + 1, G, cz + 1, B.Concrete);
  for (const [dx, dz] of [[-5, 0], [5, 0], [0, -5], [0, 5]]) {
    const horizontal = dx === 0;
    for (let i = -2; i <= 2; i++) w.set(cx + dx + (horizontal ? i : 0), G, cz + dz + (horizontal ? 0 : i), B.Sandbag);
  }
  for (let i = 0; i < 4; i++) cover(w, rng, rng.int(x0 + 1, x1 - 1), rng.int(z0 + 1, z1 - 1));
}

function block(w: World, rng: Random, x0: number, z0: number, x1: number, z1: number, out: Building[]): void {
  const width = x1 - x0 + 1, depth = z1 - z0 + 1;
  // Divide o quarteirão em 1 a 4 lotes
  const splitX = width > 18 && rng.chance(0.6);
  const splitZ = depth > 18 && rng.chance(0.6);
  const xs = splitX ? [[x0, x0 + Math.floor(width / 2) - 1], [x0 + Math.floor(width / 2) + 1, x1]] : [[x0, x1]];
  const zs = splitZ ? [[z0, z0 + Math.floor(depth / 2) - 1], [z0 + Math.floor(depth / 2) + 1, z1]] : [[z0, z1]];
  for (const [ax, bx] of xs) for (const [az, bz] of zs) {
    const lw = bx - ax + 1, ld = bz - az + 1;
    if (rng.chance(0.18) || lw < 8 || ld < 8) {
      // Pátio aberto com cobertura
      for (let i = 0; i < 3; i++) cover(w, rng, rng.int(ax + 1, bx - 1), rng.int(az + 1, bz - 1));
      continue;
    }
    const bw = rng.int(7, Math.min(14, lw - 1)), bd = rng.int(7, Math.min(14, ld - 1));
    const ox = ax + rng.int(0, lw - bw), oz = az + rng.int(0, ld - bd);
    const floors = rng.chance(0.2) ? 3 : rng.chance(0.55) ? 2 : 1;
    building(w, rng, ox, oz, ox + bw - 1, oz + bd - 1, floors);
    out.push({ x0: ox, z0: oz, x1: ox + bw - 1, z1: oz + bd - 1, floors });
    // Cobertura à volta
    for (let i = 0; i < 2; i++) {
      const side = rng.int(0, 3);
      const x = side < 2 ? rng.int(ax, bx) : side === 2 ? ax : bx;
      const z = side >= 2 ? rng.int(az, bz) : side === 0 ? az : bz;
      if (x < ox - 1 || x > ox + bw || z < oz - 1 || z > oz + bd) cover(w, rng, x, z);
    }
  }
}

/** Edifício com paredes, janelas, portas, lajes, escadas até ao telhado e parapeito. */
export function building(w: World, rng: Random, x0: number, z0: number, x1: number, z1: number, floors: number): void {
  const mat = rng.pick([B.Brick, B.Plaster, B.Plaster, B.Concrete]);
  const top = G + floors * STOREY - 1; // y da laje do telhado
  // Chão interior
  w.fill(x0, G - 1, z0, x1, G - 1, z1, B.Concrete);
  for (let f = 0; f < floors; f++) {
    const yb = G + f * STOREY; // primeiro y livre do andar
    // Paredes (3 blocos) e laje
    for (let y = yb; y < yb + STOREY - 1; y++) {
      for (let x = x0; x <= x1; x++) { w.set(x, y, z0, mat); w.set(x, y, z1, mat); }
      for (let z = z0; z <= z1; z++) { w.set(x0, y, z, mat); w.set(x1, y, z, mat); }
    }
    w.fill(x0, yb + STOREY - 1, z0, x1, yb + STOREY - 1, z1, B.Concrete);
    // Janelas: aberturas 1 × 2 a cada 3 blocos (no rés-do-chão 1 × 1, mais protegidas)
    const wy0 = yb + 1, wy1 = f === 0 ? yb + 1 : yb + 2;
    for (let x = x0 + 2; x <= x1 - 2; x += 3) for (let y = wy0; y <= wy1; y++) { w.set(x, y, z0, B.Air); w.set(x, y, z1, B.Air); }
    for (let z = z0 + 2; z <= z1 - 2; z += 3) for (let y = wy0; y <= wy1; y++) { w.set(x0, y, z, B.Air); w.set(x1, y, z, B.Air); }
    // Escada: 3 degraus de madeira e depois a laje. Alterna de lado a cada andar para os
    // degraus de um andar não ficarem por cima da passagem do andar de baixo.
    const north = f % 2 === 0;
    const sz = north ? z0 + 1 : z1 - 1;
    const dir = north ? 1 : -1;
    const sx0 = north ? x0 + 1 : x1 - 1;
    for (let k = 1; k <= 3; k++) {
      const x = sx0 + dir * (k - 1);
      w.fill(x, yb, sz, x, yb + k - 1, sz, B.Wood);
    }
    // Passagem na laje por cima dos 3 degraus (sem ela, a cabeça bate na laje a meio do salto)
    for (let k = 0; k < 3; k++) w.set(sx0 + dir * k, yb + STOREY - 1, sz, B.Air);
    // Mobília: caixotes
    if (rng.chance(0.7)) {
      const cx = rng.int(x0 + 2, x1 - 2), cz = rng.int(z0 + 3, z1 - 3);
      w.set(cx, yb, cz, B.Crate);
      if (rng.chance(0.4)) w.set(cx, yb + 1, cz, B.Crate);
    }
  }
  // Portas no rés-do-chão (2 de altura), uma por lado em metade dos lados, pelo menos 2
  const doors: [number, number][] = [
    [Math.max(Math.floor((x0 + x1) / 2), x0 + 5), z0], [Math.floor((x0 + x1) / 2), z1],
    [x0, Math.floor((z0 + z1) / 2)], [x1, Math.floor((z0 + z1) / 2)],
  ];
  let made = 0;
  doors.forEach(([x, z], i) => {
    if (made < 2 || rng.chance(0.5) || i === 3) {
      w.set(x, G, z, B.Air);
      w.set(x, G + 1, z, B.Air);
      made++;
    }
  });
  // Telhado: parapeito
  const py = top + 1;
  const roofMat = rng.chance(0.3) ? B.Roof : mat;
  for (let x = x0; x <= x1; x++) { w.set(x, py, z0, roofMat); w.set(x, py, z1, roofMat); }
  for (let z = z0; z <= z1; z++) { w.set(x0, py, z, roofMat); w.set(x1, py, z, roofMat); }
  // Saída da escada no telhado: o buraco já existe; o parapeito não a tapa
  // Edifícios danificados: um rombo numa parede e entulho
  if (rng.chance(0.3)) {
    const cx = rng.chance(0.5) ? x0 : x1;
    const cz = rng.int(z0 + 2, z1 - 2);
    const cy = G + rng.int(1, Math.max(1, floors * STOREY - 3));
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) w.set(cx, cy + dy, cz + dz, B.Air);
    const ox = cx === x0 ? cx - 1 : cx + 1;
    for (let dz = -1; dz <= 1; dz++) if (w.get(ox, G - 1, cz + dz) !== B.Air) w.set(ox, G, cz + dz, B.Rubble);
  }
}

/** Uma peça de cobertura: sacos de areia, caixotes ou um contentor. */
function cover(w: World, rng: Random, x: number, z: number): void {
  const r = rng.next();
  if (r < 0.45) {
    const len = rng.int(3, 5), along = rng.chance(0.5);
    for (let i = 0; i < len; i++) {
      const cx = x + (along ? i : 0), cz = z + (along ? 0 : i);
      if (w.get(cx, G, cz) === B.Air) w.set(cx, G, cz, B.Sandbag);
    }
  } else if (r < 0.85) {
    const h = rng.int(1, 2);
    for (let y = 0; y < h; y++) if (w.get(x, G + y, z) === B.Air) w.set(x, G + y, z, B.Crate);
    if (rng.chance(0.5) && w.get(x + 1, G, z) === B.Air) w.set(x + 1, G, z, B.Crate);
  } else {
    // Contentor 2 × 2 × 5
    const along = rng.chance(0.5);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) for (let y = 0; y < 2; y++) {
      const cx = x + (along ? i : j), cz = z + (along ? j : i);
      if (w.get(cx, G + y, cz) === B.Air) w.set(cx, G + y, cz, B.Metal);
    }
  }
}
