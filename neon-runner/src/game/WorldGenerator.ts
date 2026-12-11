import { HAZARD, PLAYER, WORLD } from '../config';
import { Random } from '../core/Random';
import { difficultyAt, lerp, reactTimeAt, speedAt } from './Difficulty';
import type { ObstacleManager } from './ObstacleManager';
import { arcPoints, maxJumpHeight, simulateJump } from './Reachability';
import type { HazardKind, Platform } from './types';

export type PatternId =
  | 'run' | 'gap' | 'gapDouble' | 'barrier' | 'laser'
  | 'droneLow' | 'droneMid' | 'stepUp' | 'stepDown' | 'stones';

/** Registo de cada desafio gerado (usado por testes e diagnóstico). */
export interface ChallengeRecord {
  pattern: PatternId;
  x: number;
  speed: number;
  /** Para precipícios: largura e desnível. */
  gap?: number;
  dh?: number;
  double?: boolean;
}

const PATTERNS: PatternId[] = [
  'run', 'gap', 'gapDouble', 'barrier', 'laser', 'droneLow', 'droneMid', 'stepUp', 'stepDown', 'stones',
];

const round1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Gerador procedural por padrões. Cada desafio é dimensionado com o alcance REAL do salto
 * (simulado com a física do jogo) à velocidade que o jogador terá nesse ponto, e é sempre
 * precedido de distância suficiente para aterrar e reagir. Ver docs/ARCHITECTURE.md.
 */
export class WorldGenerator {
  readonly rng = new Random(1);
  /** Fim da plataforma aberta (a plataforma onde se estão a acrescentar metros). */
  cursor = 0;
  groundY = 0;
  /** O próximo desafio só pode começar a partir daqui. */
  safeFrom = 0;
  startX = 0;
  private open: Platform | null = null;
  private lastPattern: PatternId = 'run';
  readonly log: ChallengeRecord[] = [];
  /** Guarda registos de desafios (desligado em jogo para não crescer). */
  recordLog = false;
  private readonly arc: { x: number; y: number }[] = [];
  private readonly singleApex = maxJumpHeight(false);

  constructor(private readonly world: ObstacleManager) {}

  reset(seed: number, startX = 0): void {
    this.rng.setSeed(seed);
    this.world.reset();
    this.log.length = 0;
    this.startX = startX;
    this.groundY = 0;
    this.open = this.world.spawnPlatform(startX - 30, startX + WORLD.startRunway, 0);
    this.cursor = startX + WORLD.startRunway;
    this.safeFrom = this.cursor;
    this.lastPattern = 'run';
  }

  ensureAhead(playerX: number): void {
    let guard = 0;
    while (this.cursor < playerX + WORLD.generateAhead && guard++ < 50) this.generateNext();
  }

  // ---------------------------------------------------------------- helpers

  private speedAtX(x: number): number {
    return speedAt(x - this.startX);
  }

  private diffAtX(x: number): number {
    return difficultyAt(x - this.startX);
  }

  /** Acrescenta metros à plataforma aberta. */
  private extend(len: number): void {
    this.cursor += Math.max(0, len);
    if (this.open) this.open.x1 = this.cursor;
  }

  /** Garante distância de reação antes do próximo desafio. */
  private lead(extra = 0): void {
    if (this.cursor < this.safeFrom) this.extend(this.safeFrom - this.cursor);
    this.extend(extra);
  }

  /** Fecha a plataforma aberta e abre outra depois de `gap` metros, com novo topo. */
  private newPlatform(gap: number, top: number): boolean {
    const t = Math.max(WORLD.minGroundY, Math.min(WORLD.maxGroundY, round1(top)));
    const pl = this.world.spawnPlatform(this.cursor + gap, this.cursor + gap, t);
    if (!pl) return false;
    this.cursor += gap;
    this.open = pl;
    this.groundY = t;
    return true;
  }

  private react(x: number): number {
    return reactTimeAt(this.diffAtX(x)) * this.speedAtX(x);
  }

  private record(r: ChallengeRecord): void {
    if (this.recordLog) this.log.push(r);
  }

  private creditArc(speed: number, x: number, y: number, count: number, double = false): void {
    for (const p of arcPoints(speed, x, y, count, double, this.arc)) this.world.spawnCredit(p.x, p.y);
  }

  private creditLine(x0: number, y: number, count: number, spacing: number): void {
    for (let i = 0; i < count; i++) this.world.spawnCredit(x0 + i * spacing, y);
  }

  // ---------------------------------------------------------------- padrões

  private weights(d: number): number[] {
    const g = this.groundY;
    const canUp = g + 0.6 <= WORLD.maxGroundY;
    const canDown = g >= 0.8;
    return PATTERNS.map((id) => {
      let w = 0;
      switch (id) {
        case 'run': w = lerp(1.1, 0.35, d); break;
        case 'gap': w = 1.2; break;
        case 'gapDouble': w = d > 0.22 ? lerp(0.3, 0.8, d) : 0; break;
        case 'barrier': w = 1.0; break;
        case 'laser': w = d > 0.05 ? 0.9 : 0; break;
        case 'droneLow': w = d > 0.1 ? 0.6 : 0; break;
        case 'droneMid': w = d > 0.15 ? 0.7 : 0; break;
        case 'stepUp': w = canUp ? 0.8 : 0; break;
        case 'stepDown': w = canDown ? 0.6 + g * 0.25 : 0; break;
        case 'stones': w = d > 0.3 ? lerp(0.3, 0.7, d) : 0; break;
      }
      // Evitar repetir o mesmo padrão seguido
      if (id === this.lastPattern && id !== 'run') w *= 0.35;
      return w;
    });
  }

  private generateNext(): void {
    const d = this.diffAtX(this.cursor);
    const id = this.rng.weighted(PATTERNS, this.weights(d));
    this.lastPattern = id;
    switch (id) {
      case 'run': return this.pRun();
      case 'gap': return this.pGap(false);
      case 'gapDouble': return this.pGap(true);
      case 'barrier': return this.pHazard('barrier');
      case 'laser': return this.pHazard('laser');
      case 'droneLow': return this.pHazard('droneLow');
      case 'droneMid': return this.pHazard('droneMid');
      case 'stepUp': return this.pStepUp();
      case 'stepDown': return this.pStepDown();
      case 'stones': return this.pStones();
    }
  }

  private pRun(): void {
    this.lead();
    const v = this.speedAtX(this.cursor);
    const len = v * this.rng.range(0.8, 1.6);
    if (this.rng.chance(0.6)) {
      const n = this.rng.int(4, 7);
      const spacing = 1.6;
      const x0 = this.cursor + (len - n * spacing) / 2;
      const y = this.groundY + (this.rng.chance(0.5) ? 0.8 : 1.4);
      this.creditLine(x0, y, n, spacing);
    }
    this.extend(len);
  }

  private pGap(double: boolean): void {
    this.lead(1);
    const x = this.cursor;
    const v = this.speedAtX(x);
    const d = this.diffAtX(x);
    let dh = 0;
    if (!double && this.rng.chance(0.5)) {
      const up = this.singleApex * WORLD.riseSafety * 0.6;
      dh = this.rng.range(-1.5, up);
    }
    const top = Math.max(WORLD.minGroundY, Math.min(WORLD.maxGroundY, round1(this.groundY + dh)));
    dh = top - this.groundY;

    const single = simulateJump(v, dh, false).range;
    let gap: number;
    let range: number;
    if (double) {
      const dbl = simulateJump(v, dh, true).range;
      const lo = single * 0.78;
      const hi = dbl * WORLD.gapSafetyDouble;
      gap = lerp(lo, hi, this.rng.range(0.2, 0.5 + 0.5 * d));
      range = dbl;
    } else {
      gap = single * WORLD.gapSafetySingle * this.rng.range(lerp(0.35, 0.6, d), lerp(0.6, 1, d));
      range = single;
    }
    gap = Math.max(2, gap);
    // Créditos no arco ideal: descolagem a meio caminho da folga
    const takeoff = x - (range - gap) * 0.5;
    this.creditArc(v, takeoff, this.groundY, double ? 9 : 6, double);
    this.record({ pattern: double ? 'gapDouble' : 'gap', x, speed: v, gap, dh, double });
    this.newPlatform(gap, top);
    this.safeFrom = this.cursor + Math.max(0, range - gap) + this.react(x) * 0.5;
    this.extend(Math.max(v * 0.6, 6));
  }

  private pHazard(kind: 'barrier' | 'laser' | 'droneLow' | 'droneMid'): void {
    this.lead(1.5);
    const v = this.speedAtX(this.cursor);
    const x = this.cursor;
    const g = this.groundY;
    const range = simulateJump(v, 0, false).range;
    let hk: HazardKind = 'barrier';
    let y = g;
    let jumpType = true;
    switch (kind) {
      case 'barrier': hk = 'barrier'; y = g; break;
      case 'laser': hk = 'laser'; y = g + HAZARD.laser.bottom; jumpType = false; break;
      case 'droneLow': hk = 'drone'; y = g + 0.3; break;
      case 'droneMid': hk = 'drone'; y = g + 1.2; jumpType = false; break;
    }
    this.extend(3);
    this.world.spawnHazard(hk, x, y);
    this.record({ pattern: kind, x, speed: v });
    if (jumpType) {
      this.creditArc(v, x - range * 0.5, g, 5);
      this.safeFrom = x + range * 0.75 + this.react(x) * 0.6;
    } else {
      this.creditLine(x - 2.4, g + 0.45, 4, 1.6);
      this.safeFrom = x + v * PLAYER.slideTime * 0.5 + this.react(x) * 0.7;
    }
  }

  private pStepUp(): void {
    this.lead(1);
    const x = this.cursor;
    const v = this.speedAtX(x);
    const maxRise = Math.min(this.singleApex * WORLD.riseSafety, WORLD.maxGroundY - this.groundY);
    if (maxRise < 0.5) return this.pRun();
    const rise = round1(this.rng.range(0.5, maxRise));
    const range = simulateJump(v, rise, false).range;
    this.creditArc(v, x - range * 0.55, this.groundY, 5);
    this.record({ pattern: 'stepUp', x, speed: v, dh: rise, gap: 0 });
    this.newPlatform(0, this.groundY + rise);
    this.safeFrom = this.cursor + range * 0.6 + this.react(x) * 0.6;
    this.extend(Math.max(v * 0.8, 8));
  }

  private pStepDown(): void {
    this.lead(1);
    const x = this.cursor;
    const v = this.speedAtX(x);
    const maxDrop = Math.min(2.6, this.groundY - WORLD.minGroundY);
    if (maxDrop < 0.5) return this.pRun();
    const drop = round1(this.rng.range(0.5, maxDrop));
    const range = simulateJump(v, -drop, false).range;
    const gap = this.rng.chance(0.5) ? range * WORLD.gapSafetySingle * this.rng.range(0.3, 0.6) : 0;
    if (gap > 0) this.creditArc(v, x - (range - gap) * 0.5, this.groundY, 6);
    this.record({ pattern: 'stepDown', x, speed: v, dh: -drop, gap });
    this.newPlatform(gap, this.groundY - drop);
    this.safeFrom = this.cursor + Math.max(0, range - gap) + this.react(x) * 0.5;
    this.extend(Math.max(v * 0.6, 6));
  }

  private pStones(): void {
    this.lead(1);
    const n = this.rng.int(2, 3);
    for (let i = 0; i < n; i++) {
      const x = this.cursor;
      const v = this.speedAtX(x);
      let top = round1(this.groundY + this.rng.range(-0.8, 0.8));
      top = Math.max(WORLD.minGroundY, Math.min(WORLD.maxGroundY, top));
      const dh = top - this.groundY;
      const range = simulateJump(v, dh, false).range;
      const gap = Math.max(2, range * this.rng.range(0.3, 0.48));
      this.creditArc(v, x - (range - gap) * 0.5, this.groundY, 4);
      this.record({ pattern: 'stones', x, speed: v, gap, dh });
      this.newPlatform(gap, top);
      const last = i === n - 1;
      const len = last ? Math.max(v * 0.6, 6) : Math.max(range * 0.8, v * 0.5);
      this.safeFrom = this.cursor + Math.max(0, range - gap) + this.react(x) * 0.5;
      this.extend(len);
    }
  }
}
