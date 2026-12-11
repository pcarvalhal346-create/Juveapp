import * as THREE from 'three';

/** Paletas dos biomas: o ambiente muda a cada 1000 m (com transição suave). */
export interface Biome {
  name: string;
  sky0: string;
  sky1: string;
  sky2: string;
  fog: string;
  edgeA: string;
  edgeB: string;
  light: string;
}

export const BIOMES: readonly Biome[] = [
  { name: 'Distrito Néon', sky0: '#04010d', sky1: '#1b0838', sky2: '#5a1468', fog: '#2b1050', edgeA: '#19f0ff', edgeB: '#ff2bd6', light: '#ff6be0' },
  { name: 'Porto Ácido', sky0: '#010a08', sky1: '#05261f', sky2: '#0f5a3a', fog: '#0c3a2c', edgeA: '#9dff3a', edgeB: '#00ffa3', light: '#6bffb0' },
  { name: 'Céu de Brasas', sky0: '#0d0302', sky1: '#3a0d08', sky2: '#a33a12', fog: '#4a1a10', edgeA: '#ffb347', edgeB: '#ff2346', light: '#ff8a4a' },
  { name: 'Zona Glaciar', sky0: '#01040d', sky1: '#08203f', sky2: '#2a6aa8', fog: '#123a66', edgeA: '#bff6ff', edgeB: '#8a3bff', light: '#8ad8ff' },
  { name: 'Núcleo Sintético', sky0: '#070008', sky1: '#24002e', sky2: '#6a0f8a', fog: '#3a0a4a', edgeA: '#ffd84a', edgeB: '#19f0ff', light: '#d06bff' },
];

export const BIOME_LENGTH = 1000;

export function biomeIndexAt(distance: number): number {
  return Math.floor(Math.max(0, distance) / BIOME_LENGTH) % BIOMES.length;
}

export interface BiomeTargets {
  sky0: THREE.Color;
  sky1: THREE.Color;
  sky2: THREE.Color;
  fog: THREE.Color;
  setEdges(a: THREE.Color, b: THREE.Color): void;
  light: THREE.Color;
  setClear(c: THREE.Color): void;
}

/** Interpola as cores atuais para as do bioma da distância corrente. */
export class BiomeManager {
  private index = -1;
  private readonly cur = { sky0: new THREE.Color(), sky1: new THREE.Color(), sky2: new THREE.Color(), fog: new THREE.Color(), edgeA: new THREE.Color(), edgeB: new THREE.Color(), light: new THREE.Color() };
  private readonly dst = { sky0: new THREE.Color(), sky1: new THREE.Color(), sky2: new THREE.Color(), fog: new THREE.Color(), edgeA: new THREE.Color(), edgeB: new THREE.Color(), light: new THREE.Color() };

  constructor(private readonly t: BiomeTargets) {
    this.snap(0);
  }

  get current(): Biome {
    return BIOMES[Math.max(0, this.index)];
  }

  /** Muda já, sem transição (início de partida). */
  snap(distance: number): void {
    this.index = biomeIndexAt(distance);
    this.setDst(BIOMES[this.index]);
    for (const k of Object.keys(this.cur) as (keyof typeof this.cur)[]) this.cur[k].copy(this.dst[k]);
    this.apply();
  }

  /** Devolve o bioma novo quando muda (para o aviso no ecrã), senão null. */
  update(dt: number, distance: number): Biome | null {
    const i = biomeIndexAt(distance);
    let changed: Biome | null = null;
    if (i !== this.index) {
      this.index = i;
      this.setDst(BIOMES[i]);
      changed = BIOMES[i];
    }
    const k = 1 - Math.exp(-dt * 0.9);
    for (const key of Object.keys(this.cur) as (keyof typeof this.cur)[]) this.cur[key].lerp(this.dst[key], k);
    this.apply();
    return changed;
  }

  private setDst(b: Biome): void {
    this.dst.sky0.set(b.sky0);
    this.dst.sky1.set(b.sky1);
    this.dst.sky2.set(b.sky2);
    this.dst.fog.set(b.fog);
    this.dst.edgeA.set(b.edgeA);
    this.dst.edgeB.set(b.edgeB);
    this.dst.light.set(b.light);
  }

  private apply(): void {
    const t = this.t;
    t.sky0.copy(this.cur.sky0);
    t.sky1.copy(this.cur.sky1);
    t.sky2.copy(this.cur.sky2);
    t.fog.copy(this.cur.fog);
    t.light.copy(this.cur.light);
    t.setEdges(this.cur.edgeA, this.cur.edgeB);
    t.setClear(this.cur.sky0);
  }
}
