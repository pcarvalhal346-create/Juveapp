import { CRUMBLE, HAZARD, PATROL, WORLD } from '../config';
import { ObjectPool } from '../core/ObjectPool';
import type { Credit, Hazard, HazardKind, Platform, PlatformKind, PowerUp, PowerUpKind, WallZone } from './types';

/** Base atual de um perigo no instante t (função pura: usada pela simulação e pelo bot). */
export function hazardYAt(h: Hazard, t: number): number {
  if (h.kind !== 'drone') return h.y;
  if (h.amp > 0) return h.y + h.amp * (0.5 + 0.5 * Math.sin(t * PATROL.frequency + h.phase));
  return h.y + Math.sin(t * 3 + h.phase) * HAZARD.drone.bob;
}

/** Topo atual de uma plataforma que desaba (função pura do instante em que foi pisada). */
export function platformTopAt(pl: Platform, t: number): number {
  if (pl.kind !== 'crumble' || pl.triggerAt < 0) return pl.baseTop;
  const f = t - pl.triggerAt - CRUMBLE.delay;
  return f > 0 ? pl.baseTop - 0.5 * CRUMBLE.gravity * f * f : pl.baseTop;
}

export function findPlatform(platforms: readonly Platform[], id: number): Platform | null {
  for (let i = 0; i < platforms.length; i++) if (platforms[i].id === id) return platforms[i];
  return null;
}

/**
 * Dono das entidades do mundo. Plataformas e paredes ficam em arrays ordenados por x
 * (necessário para colisões rápidas); perigos, créditos e power-ups vivem em pools de
 * capacidade fixa. Tudo é reciclado quando fica para trás — memória constante.
 */
export class ObstacleManager {
  readonly platforms: Platform[] = [];
  readonly walls: WallZone[] = [];
  private freePlatforms: Platform[] = [];
  private freeWalls: WallZone[] = [];
  readonly hazardPool: ObjectPool<Hazard>;
  readonly creditPool: ObjectPool<Credit>;
  readonly powerPool: ObjectPool<PowerUp>;
  private nextId = 1;
  time = 0;

  constructor() {
    for (let i = 0; i < WORLD.maxPlatforms; i++) {
      this.freePlatforms.push({ x0: 0, x1: 0, top: 0, id: 0, kind: 'solid', baseTop: 0, triggerAt: -1 });
    }
    for (let i = 0; i < WORLD.maxWalls; i++) this.freeWalls.push({ x0: 0, x1: 0, y0: 0, y1: 0, id: 0 });
    this.hazardPool = new ObjectPool<Hazard>(
      () => ({ kind: 'barrier', x: 0, y: 0, w: 0, h: 0, curY: 0, phase: 0, amp: 0, alive: false, id: 0 }),
      WORLD.maxHazards,
      (h) => { h.alive = false; },
    );
    this.creditPool = new ObjectPool<Credit>(() => ({ x: 0, y: 0, collected: false, id: 0 }), WORLD.maxCredits);
    this.powerPool = new ObjectPool<PowerUp>(() => ({ kind: 'magnet', x: 0, y: 0, taken: false, id: 0 }), WORLD.maxPowerUps);
  }

  get hazards(): readonly Hazard[] {
    return this.hazardPool.active;
  }

  get credits(): readonly Credit[] {
    return this.creditPool.active;
  }

  get powerUps(): readonly PowerUp[] {
    return this.powerPool.active;
  }

  reset(): void {
    while (this.platforms.length) this.freePlatforms.push(this.platforms.pop()!);
    while (this.walls.length) this.freeWalls.push(this.walls.pop()!);
    this.hazardPool.releaseAll();
    this.creditPool.releaseAll();
    this.powerPool.releaseAll();
    this.time = 0;
  }

  /** Adiciona uma plataforma (tem de começar depois da anterior). */
  spawnPlatform(x0: number, x1: number, top: number, kind: PlatformKind = 'solid'): Platform | null {
    const pl = this.freePlatforms.pop();
    if (!pl) return null;
    pl.x0 = x0;
    pl.x1 = x1;
    pl.top = top;
    pl.baseTop = top;
    pl.kind = kind;
    pl.triggerAt = -1;
    pl.id = this.nextId++;
    this.platforms.push(pl);
    return pl;
  }

  spawnWall(x0: number, x1: number, y0: number, y1: number): WallZone | null {
    const w = this.freeWalls.pop();
    if (!w) return null;
    Object.assign(w, { x0, x1, y0, y1, id: this.nextId++ });
    this.walls.push(w);
    return w;
  }

  spawnHazard(kind: HazardKind, x: number, y: number, amp = 0): Hazard | null {
    const h = this.hazardPool.acquire();
    if (!h) return null;
    h.kind = kind;
    h.x = x;
    h.y = y;
    h.amp = amp;
    h.alive = true;
    h.id = this.nextId++;
    h.phase = (h.id * 1.618) % (Math.PI * 2);
    switch (kind) {
      case 'barrier': h.w = HAZARD.barrier.w; h.h = HAZARD.barrier.h; break;
      case 'laser': h.w = HAZARD.laser.w; h.h = HAZARD.laser.top - HAZARD.laser.bottom; break;
      case 'drone': h.w = HAZARD.drone.w; h.h = HAZARD.drone.h; break;
    }
    h.curY = hazardYAt(h, this.time);
    return h;
  }

  spawnCredit(x: number, y: number): Credit | null {
    const c = this.creditPool.acquire();
    if (!c) return null;
    c.x = x;
    c.y = y;
    c.collected = false;
    c.id = this.nextId++;
    return c;
  }

  spawnPowerUp(kind: PowerUpKind, x: number, y: number): PowerUp | null {
    const p = this.powerPool.acquire();
    if (!p) return null;
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.taken = false;
    p.id = this.nextId++;
    return p;
  }

  platformAt(x: number): Platform | null {
    for (const pl of this.platforms) {
      if (x >= pl.x0 && x < pl.x1) return pl;
      if (pl.x0 > x) break;
    }
    return null;
  }

  /** Avança o tempo do mundo: drones, plataformas a desabar, reciclagem. */
  update(dt: number, playerX: number): void {
    this.time += dt;
    const t = this.time;
    const hz = this.hazardPool.active;
    for (let i = 0; i < hz.length; i++) hz[i].curY = hazardYAt(hz[i], t);
    const pls = this.platforms;
    for (let i = 0; i < pls.length; i++) if (pls[i].triggerAt >= 0) pls[i].top = platformTopAt(pls[i], t);
    this.recycle(playerX - WORLD.recycleBehind);
  }

  private recycle(limit: number): void {
    while (this.platforms.length > 1 && this.platforms[0].x1 < limit) this.freePlatforms.push(this.platforms.shift()!);
    while (this.walls.length && this.walls[0].x1 < limit) this.freeWalls.push(this.walls.shift()!);
    const hz = this.hazardPool.active;
    for (let i = hz.length - 1; i >= 0; i--) if (hz[i].x < limit) this.hazardPool.releaseAt(i);
    const cr = this.creditPool.active;
    for (let i = cr.length - 1; i >= 0; i--) if (cr[i].x < limit || cr[i].collected) this.creditPool.releaseAt(i);
    const pw = this.powerPool.active;
    for (let i = pw.length - 1; i >= 0; i--) if (pw[i].x < limit || pw[i].taken) this.powerPool.releaseAt(i);
  }
}
