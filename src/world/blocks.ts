/** Tipos de bloco. O índice é o valor guardado no mundo (Uint8). */
export const enum B {
  Air = 0,
  Bedrock,
  Sand,
  Earth,
  Asphalt,
  Concrete,
  Brick,
  Plaster,
  Wood,
  Metal,
  Crate,
  Sandbag,
  Rock,
  Roof,
  Rubble,
  Stripe,
}

export interface BlockDef {
  name: string;
  /** Pontos de vida (explosões e tiros); Infinity = indestrutível. */
  hp: number;
  /** Cor média (partículas, minimapa). */
  color: number;
  /** Tile do atlas: topo, lados, fundo. */
  tiles: [number, number, number];
}

export const BLOCKS: BlockDef[] = [
  { name: 'ar', hp: 0, color: 0x000000, tiles: [0, 0, 0] },
  { name: 'base', hp: Infinity, color: 0x2a2622, tiles: [0, 0, 0] },
  { name: 'areia', hp: 40, color: 0xd8b57a, tiles: [1, 1, 1] },
  { name: 'terra batida', hp: 50, color: 0x9a6f48, tiles: [2, 2, 2] },
  { name: 'asfalto', hp: 120, color: 0x3a3a3e, tiles: [3, 3, 3] },
  { name: 'betão', hp: 160, color: 0x9c9a94, tiles: [4, 4, 4] },
  { name: 'tijolo', hp: 110, color: 0xa04e36, tiles: [5, 5, 5] },
  { name: 'reboco', hp: 70, color: 0xe2cfa6, tiles: [6, 6, 6] },
  { name: 'madeira', hp: 45, color: 0x8c6239, tiles: [7, 7, 7] },
  { name: 'metal', hp: 260, color: 0x6c7378, tiles: [8, 8, 8] },
  { name: 'caixote', hp: 60, color: 0x5c6b3a, tiles: [9, 10, 9] },
  { name: 'saco de areia', hp: 90, color: 0xb89a66, tiles: [11, 11, 11] },
  { name: 'rocha', hp: Infinity, color: 0x8a7a66, tiles: [12, 12, 12] },
  { name: 'telhado', hp: 70, color: 0xb0563a, tiles: [13, 13, 13] },
  { name: 'entulho', hp: 30, color: 0x8b847a, tiles: [14, 14, 14] },
  { name: 'faixa', hp: 120, color: 0x3a3a3e, tiles: [15, 3, 3] },
];

export const isSolid = (id: number): boolean => id !== B.Air;
