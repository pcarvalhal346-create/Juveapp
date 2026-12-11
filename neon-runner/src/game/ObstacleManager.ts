import { HAZARD, WORLD } from '../config';
import { ObjectPool } from '../core/ObjectPool';
import type { Credit, Hazard, HazardKind, Platform } from './types';

/**
 * Dono das entidades do mundo. Plataformas ficam num array ordenado por x (necessário para
 * colisões rápidas); perigos e créditos vivem em pools de capacidade fixa.
 * Tudo é reciclado quando fica para trás — memória constante durante toda a partida.
 */
export class ObstacleManager {
  readonly platforms: Platform[] = [];
  private freePlatforms: Platform[] = [];
  readonly hazardPool: ObjectPool<Hazard>;
  readonly creditPool: ObjectPool<Credit>;
  private nextId = 1;
  time = 0;

  constructor() {
    for (let i = 0; i < WORLD.maxPlatforms; i++) this.freePlatforms.push({ x0: 0, x1: 0, top: 0, id: 0 });
    this.hazardPool = new ObjectPool<Hazard>(
      () => ({ kind: 'barrier', x: 0, y: 0, w: 0, h: 0, curY: 0, phase: 0, alive: false, id: 0 }),
      WORLD.maxHazards,
      (h) => { h.alive = false; },
    );
    this.creditPool = new ObjectPool<Credit>(
      () => ({ x: 0, y: 0, collected: false, id: 0 }),
      WORLD.maxCredits,
    );
  }

  get hazards(): readonly Hazard[] {
    return this.hazardPool.active;
  }

  get credits(): readonly Credit[] {
    return this.creditPool.active;
  }

  reset(): void {
    while (this.platforms.length) this.freePlatforms.push(this.platforms.pop()!);
    this.hazardPool.releaseAll();
    this.creditPool.releaseAll();
    this.time = 0;
  }

  /** Adiciona uma plataforma (tem de começar depois da anterior). */
  spawnPlatform(x0: number, x1: number, top: number): Platform | null {
    const pl = this.freePlatforms.pop();
    if (!pl) return null;
    pl.x0 = x0;
    pl.x1 = x1;
    pl.top = top;
    pl.id = this.nextId++;
    this.platforms.push(pl);
    return pl;
  }

  spawnHazard(kind: HazardKind, x: number, y: number): Hazard | null {
    const h = this.hazardPool.acquire();
    if (!h) return null;
    h.kind = kind;
    h.x = x;
    h.y = y;
    h.curY = y;
    h.alive = true;
    h.id = this.nextId++;
    h.phase = (h.id * 1.618) % (Math.PI * 2);
    switch (kind) {
      case 'barrier': h.w = HAZARD.barrier.w; h.h = HAZARD.barrier.h; break;
      case 'laser': h.w = HAZARD.laser.w; h.h = HAZARD.laser.top - HAZARD.laser.bottom; break;
      case 'drone': h.w = HAZARD.drone.w; h.h = HAZARD.drone.h; break;
    }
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

  platformAt(x: number): Platform | null {
    for (const pl of this.platforms) {
      if (x >= pl.x0 && x < pl.x1) return pl;
      if (pl.x0 > x) break;
    }
    return null;
  }

  update(dt: number, playerX: number): void {
    this.time += dt;
    const t = this.time;
    const hz = this.hazardPool.active;
    for (let i = 0; i < hz.length; i++) {
      const h = hz[i];
      if (h.kind === 'drone') h.curY = h.y + Math.sin(t * 3 + h.phase) * HAZARD.drone.bob;
    }
    this.recycle(playerX - WORLD.recycleBehind);
  }

  private recycle(limit: number): void {
    // Plataformas (sempre pela frente do array: estão ordenadas)
    while (this.platforms.length > 1 && this.platforms[0].x1 < limit) {
      this.freePlatforms.push(this.platforms.shift()!);
    }
    const hz = this.hazardPool.active;
    for (let i = hz.length - 1; i >= 0; i--) if (hz[i].x < limit) this.hazardPool.releaseAt(i);
    const cr = this.creditPool.active;
    for (let i = cr.length - 1; i >= 0; i--) {
      if (cr[i].x < limit || cr[i].collected) this.creditPool.releaseAt(i);
    }
  }
}
