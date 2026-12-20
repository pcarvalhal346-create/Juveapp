import { BOT, GRENADE, PLAYER, SCOPE, SCORE, SIM, WAVES } from '../config';
import { EventBus } from '../core/EventBus';
import { Random } from '../core/Random';
import { BLOCKS } from '../world/blocks';
import { generateMap, type MapInfo } from '../world/MapGen';
import { lineOfSight, rayAabb, raycastVoxels, type VoxelHit } from '../world/Raycast';
import type { World } from '../world/World';
import { botBoxes, makeBot, type Bot } from './Bot';
import { NavField } from './Nav';
import { fits, makeBody, moveBody, type Body } from './Physics';
import type { GameEvents, InputFrame, V3 } from './types';
import {
  WEAPONS, canFire, consumeShot, damageAt, newWeaponState, spreadFor, startReload, tickWeapon, type WeaponState,
} from './Weapons';

export interface PlayerState {
  body: Body;
  yaw: number;
  pitch: number;
  health: number;
  alive: boolean;
  /** Tempo desde o último dano (regeneração ao estilo dos FPS modernos). */
  hurtT: number;
  crouched: boolean;
  sprinting: boolean;
  /** 0 = à anca, 1 = em mira. */
  ads: number;
  weapons: WeaponState[];
  current: number;
  /** Troca de arma em curso (baixa e levanta). */
  switchT: number;
  grenades: number;
  /** Recuo ainda por recuperar. */
  recoil: number;
  /** Fração de movimento horizontal (0–1), para dispersão e animação. */
  moving: number;
  stepAcc: number;
  eye: number;
  /** Rajada em curso (padrão de recuo fixo) e tempo desde o último tiro. */
  sprayN: number;
  sprayT: number;
  /** Oscilação da luneta, fôlego (s) e se está a suster a respiração. */
  swayT: number;
  breath: number;
  holding: boolean;
  /** Já escalou neste salto; altura do chão de onde saltou. */
  mantled: boolean;
  groundY: number;
}

export interface Grenade {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  fuse: number;
  alive: boolean;
}

export interface Pickup {
  x: number; y: number; z: number;
  t: number;
  alive: boolean;
}

export interface Stats {
  shots: number;
  hits: number;
  kills: number;
  headshots: number;
  score: number;
  time: number;
  wave: number;
}

export type WavePhase = 'break' | 'fight';

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));

/**
 * Partida completa sem dependências de browser: jogador, bots com IA, armas, granadas,
 * destruição de blocos e vagas. O motor conduz uma instância em passo fixo e os testes usam
 * exatamente o mesmo código.
 */
export class Game {
  readonly events = new EventBus<GameEvents>();
  map!: MapInfo;
  world!: World;
  nav!: NavField;
  player!: PlayerState;
  bots: Bot[] = [];
  grenades: Grenade[] = [];
  pickups: Pickup[] = [];
  stats: Stats = { shots: 0, hits: 0, kills: 0, headshots: 0, score: 0, time: 0, wave: 0 };
  phase: WavePhase = 'break';
  phaseT = 0;
  toSpawn = 0;
  private spawnT = 0;
  private navT = 0;
  private nextBotId = 1;
  private rng = new Random(1);
  readonly dt = SIM.dt;
  /** Para os testes: os bots não disparam. */
  botsPassive = false;
  private readonly hit: VoxelHit = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, dist: 0, id: 0 };

  reset(seed = 1, mapSeed = 7): void {
    this.rng = new Random(seed);
    this.map = generateMap(mapSeed);
    this.world = this.map.world;
    this.nav = new NavField(this.world);
    const s = this.map.playerSpawn;
    this.player = {
      body: makeBody(s.x, s.y, s.z, PLAYER.width, PLAYER.height),
      yaw: 0, pitch: 0, health: PLAYER.maxHealth, alive: true, hurtT: 99, crouched: false, sprinting: false, ads: 0,
      weapons: WEAPONS.map(newWeaponState), current: 0, switchT: 0, grenades: GRENADE.start, recoil: 0, moving: 0,
      stepAcc: 0, eye: PLAYER.eye, sprayN: 0, sprayT: 9, swayT: 0, breath: SCOPE.breath, holding: false, mantled: false, groundY: s.y,
    };
    // Olhar para o centro do mapa
    this.player.yaw = Math.atan2(-(this.world.sx / 2 - s.x), -(this.world.sz / 2 - s.z));
    this.bots = [];
    this.grenades = [];
    this.pickups = [];
    this.stats = { shots: 0, hits: 0, kills: 0, headshots: 0, score: 0, time: 0, wave: 0 };
    this.phase = 'break';
    this.phaseT = 3;
    this.toSpawn = 0;
    this.nextBotId = 1;
  }

  get weapon(): WeaponState {
    return this.player.weapons[this.player.current];
  }

  /** Dificuldade 0–1 a partir da vaga. */
  get difficulty(): number {
    return Math.min(1, Math.max(0, (this.stats.wave - 1) / 8));
  }

  /** Desvio da mira pela oscilação da luneta (afeta o tiro e a câmara). */
  aimOffset(): { yaw: number; pitch: number } {
    const p = this.player;
    if (p.weapons[p.current].def.kind !== 'sniper' || p.ads < 0.5) return { yaw: 0, pitch: 0 };
    const t = p.swayT;
    let a = SCOPE.sway * (p.ads - 0.5) * 2 * (p.crouched ? 0.55 : 1) * (1 + p.moving);
    if (p.holding) a *= 0.12;
    return { yaw: (Math.sin(t * 0.9) + Math.sin(t * 2.3) * 0.35) * a, pitch: (Math.sin(t * 1.3 + 1) * 0.8 + Math.sin(t * 2.9) * 0.25) * a };
  }

  eyePos(): V3 {
    const b = this.player.body;
    return { x: b.x, y: b.y + this.player.eye, z: b.z };
  }

  step(input: InputFrame): void {
    const dt = this.dt;
    this.stats.time += dt;
    if (this.player.alive) this.updatePlayer(input, dt);
    this.updateNav(dt);
    this.pickShooters();
    for (const b of this.bots) this.updateBot(b, dt);
    this.bots = this.bots.filter((b) => b.alive || b.deathT < 4);
    this.updateGrenades(dt);
    this.updatePickups(dt);
    this.updateWaves(dt);
  }

  // ------------------------------------------------------------------ jogador

  private updatePlayer(inp: InputFrame, dt: number): void {
    const p = this.player;
    const b = p.body;
    const w = this.world;

    // Agachar (levantar só se houver espaço)
    if (inp.crouch && !p.crouched) { p.crouched = true; b.h = PLAYER.crouchHeight; }
    else if (!inp.crouch && p.crouched && fits(w, b, PLAYER.height)) { p.crouched = false; b.h = PLAYER.height; }
    p.eye += ((p.crouched ? PLAYER.crouchEye : PLAYER.eye) - p.eye) * Math.min(1, dt * 14);

    // Troca de arma
    let want = inp.weapon;
    if (inp.cycle !== 0) want = (p.current + inp.cycle + p.weapons.length) % p.weapons.length;
    if (want >= 0 && want < p.weapons.length && want !== p.current) {
      this.weapon.reloading = 0;
      p.current = want;
      p.switchT = 0.4;
      this.events.emit('switch', { weapon: this.weapon.def.id });
    }
    if (p.switchT > 0) p.switchT = Math.max(0, p.switchT - dt);

    const ws = this.weapon;
    const def = ws.def;
    // Mira
    const adsTarget = inp.ads && p.switchT <= 0 ? 1 : 0;
    const adsRate = dt / def.adsTime;
    // Aproxima-se do alvo sem o ultrapassar (antes, em mira total, alternava a cada passo e a arma tremia)
    p.ads = adsTarget >= p.ads ? Math.min(adsTarget, p.ads + adsRate) : Math.max(adsTarget, p.ads - adsRate * 1.4);

    // Luneta: oscila; Shift em mira suster a respiração por uns segundos
    p.swayT += dt;
    const wantHold = inp.sprint && def.kind === 'sniper' && p.ads > 0.5;
    if (wantHold && p.breath > 0 && (p.holding || p.breath > 0.5)) {
      p.holding = true;
      p.breath = Math.max(0, p.breath - dt);
    } else {
      p.holding = false;
      p.breath = Math.min(SCOPE.breath, p.breath + (dt * SCOPE.breath) / SCOPE.breathRecover);
    }
    const sprintKey = inp.sprint && !(def.kind === 'sniper' && p.ads > 0.2);

    // Movimento
    const fwd = inp.moveZ, side = inp.moveX;
    const len = Math.hypot(fwd, side);
    p.sprinting = sprintKey && fwd > 0.3 && !p.crouched && p.ads < 0.2 && !inp.fire && ws.reloading <= 0;
    const speed = p.sprinting ? PLAYER.sprint : p.crouched ? PLAYER.crouch : p.ads > 0.5 ? PLAYER.ads : PLAYER.walk;
    const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
    let wx = 0, wz = 0;
    if (len > 0.01) {
      const k = Math.min(1, len) / len;
      // frente = (-sin, -cos); direita = (cos, -sin)
      wx = (-sin * fwd + cos * side) * k * speed;
      wz = (-cos * fwd - sin * side) * k * speed;
    }
    const accel = b.onGround ? PLAYER.accel : PLAYER.airAccel;
    const dvx = wx - b.vx, dvz = wz - b.vz;
    const dv = Math.hypot(dvx, dvz);
    const maxDv = accel * dt;
    if (dv > maxDv) { b.vx += (dvx / dv) * maxDv; b.vz += (dvz / dv) * maxDv; }
    else { b.vx = wx; b.vz = wz; }
    if (len < 0.01 && b.onGround) {
      const f = Math.max(0, 1 - PLAYER.friction * dt);
      b.vx *= f; b.vz *= f;
    }
    if (inp.jump && b.onGround && !p.crouched) {
      b.vy = PLAYER.jump;
      b.onGround = false;
      this.events.emit('jump', {});
    }
    b.vy -= PLAYER.gravity * dt;
    const fallV = b.vy;
    const wasGround = b.onGround;
    moveBody(w, b, dt);
    if (!wasGround && b.onGround && fallV < -6) this.events.emit('land', { speed: -fallV });
    if (b.onGround) { p.mantled = false; p.groundY = b.y; }
    else if (b.blocked && fwd > 0.4 && !p.mantled && !p.crouched) this.tryMantle(sin, cos);
    if (b.y < -5) this.damagePlayer(999, b.x, b.z, 0);
    const hs = Math.hypot(b.vx, b.vz);
    p.moving = Math.min(1, hs / PLAYER.walk);
    if (b.onGround && hs > 1) {
      p.stepAcc += hs * dt;
      const stride = p.sprinting ? 2.4 : 1.9;
      if (p.stepAcc > stride) { p.stepAcc = 0; this.events.emit('step', { sprint: p.sprinting }); }
    }

    p.sprayT += dt;
    // Recuo: recupera parte da subida
    if (p.recoil > 0) {
      const r = p.recoil * Math.min(1, dt * 5);
      p.recoil -= r;
      p.pitch -= r * 0.7;
    }

    // Arma
    if (tickWeapon(ws, dt)) this.events.emit('reloaded', { weapon: def.id });
    if (inp.reload && startReload(ws)) this.events.emit('reload', { weapon: def.id });
    // Um toque rápido também dispara um tiro com as automáticas
    const trigger = def.auto ? inp.fire || inp.firePressed : inp.firePressed;
    if (trigger && p.switchT <= 0 && !p.sprinting) {
      if (canFire(ws)) {
        this.fire(ws);
        if (ws.ammo === 0 && startReload(ws)) this.events.emit('reload', { weapon: def.id });
      } else if (ws.ammo === 0 && ws.reloading <= 0 && inp.firePressed) {
        this.events.emit('empty', { weapon: def.id });
        if (startReload(ws)) this.events.emit('reload', { weapon: def.id });
      }
    }

    // Granada
    if (inp.grenade && p.grenades > 0 && p.switchT <= 0) {
      p.grenades--;
      const e = this.eyePos();
      const cp = Math.cos(p.pitch + 0.15);
      const dx = -Math.sin(p.yaw) * cp, dy = Math.sin(p.pitch + 0.15), dz = -Math.cos(p.yaw) * cp;
      this.grenades.push({
        x: e.x + dx * 0.5, y: e.y - 0.1, z: e.z + dz * 0.5,
        vx: dx * GRENADE.throwSpeed + b.vx * 0.5, vy: dy * GRENADE.throwSpeed + 2, vz: dz * GRENADE.throwSpeed + b.vz * 0.5,
        fuse: GRENADE.fuse, alive: true,
      });
      this.events.emit('grenadeThrow', { at: e });
    }

    // Regeneração
    p.hurtT += dt;
    if (p.hurtT > PLAYER.regenDelay && p.health < PLAYER.maxHealth) p.health = Math.min(PLAYER.maxHealth, p.health + PLAYER.regenRate * dt);
  }

  private fire(ws: WeaponState): void {
    const p = this.player;
    const def = ws.def;
    consumeShot(ws);
    this.stats.shots++;
    const e = this.eyePos();
    const spread = spreadFor(def, p.ads, p.moving, !p.body.onGround, p.crouched);
    const off = this.aimOffset();
    if (p.sprayT > 0.32) p.sprayN = 0;
    let anyHit = false, headAny = false, killAny = false;
    for (let i = 0; i < def.pellets; i++) {
      const r = spread * Math.sqrt(this.rng.next());
      const th = this.rng.next() * Math.PI * 2;
      const yaw = p.yaw + off.yaw + r * Math.cos(th);
      const pitch = p.pitch + off.pitch + r * Math.sin(th);
      const cp = Math.cos(pitch);
      const dx = -Math.sin(yaw) * cp, dy = Math.sin(pitch), dz = -Math.cos(yaw) * cp;
      const res = this.traceShot(e, dx, dy, dz, def.range);
      const to = { x: e.x + dx * res.dist, y: e.y + dy * res.dist, z: e.z + dz * res.dist };
      if (res.bot) {
        anyHit = true;
        const dmg = damageAt(def, res.dist, res.head);
        const killed = this.damageBot(res.bot, dmg, res.head, def.id, false);
        if (res.head) headAny = true;
        if (killed) killAny = true;
        this.events.emit('shot', { weapon: def.id, from: e, to, hit: 'bot', block: 0, normal: { x: -dx, y: -dy, z: -dz } });
      } else if (res.block) {
        const h = this.hit;
        const broken = this.world.hit(h.x, h.y, h.z, def.blockDamage);
        this.events.emit('shot', { weapon: def.id, from: e, to, hit: 'block', block: h.id, normal: { x: h.nx, y: h.ny, z: h.nz } });
        if (broken) this.onBlockBroken(h.x, h.y, h.z, broken);
      } else {
        this.events.emit('shot', { weapon: def.id, from: e, to, hit: 'none', block: 0, normal: { x: 0, y: 1, z: 0 } });
      }
    }
    if (anyHit) {
      this.stats.hits++;
      this.events.emit('hitmarker', { head: headAny, kill: killAny });
    }
    // Recuo (menor em mira e agachado)
    const k = (1 - p.ads * 0.45) * (p.crouched ? 0.8 : 1);
    const up = def.recoilUp * k;
    p.pitch = Math.min(1.5, p.pitch + up);
    p.recoil += up;
    // Padrão fixo (aprende-se a compensar): sobe a direito, depois puxa para um lado e para o outro
    const n = p.sprayN;
    const pattern = def.auto ? (n < 4 ? 0.15 : Math.sin((n - 4) * 0.42) * 1.1) : (this.rng.next() * 2 - 1);
    p.yaw += (pattern + (this.rng.next() * 2 - 1) * 0.2) * def.recoilSide * k;
    p.sprayN++;
    p.sprayT = 0;
  }

  /** Escalar: a bater numa parede no ar, sobe se houver um rebordo até 2 blocos acima dos pés. */
  private tryMantle(sin: number, cos: number): void {
    const p = this.player, b = p.body, w = this.world;
    const fx = Math.floor(b.x - sin * (b.hw + 0.3)), fz = Math.floor(b.z - cos * (b.hw + 0.3));
    const fy = Math.floor(b.y + 0.05);
    for (let ly = fy; ly <= fy + 2; ly++) {
      if (!w.solidAt(fx + 0.5, ly + 0.5, fz + 0.5)) continue;
      const top = ly + 1;
      // Até 2 blocos acima do chão de onde saltou (não conta a altura ganha no ar)
      if (top - p.groundY > 2.05 || top - b.y < 0.3) continue;
      if (w.solidAt(fx + 0.5, top + 0.5, fz + 0.5) || w.solidAt(fx + 0.5, top + 1.5, fz + 0.5)) continue;
      if (w.solidAt(b.x, top + 1.5, b.z)) continue; // cabeça bate em algo
      const h = top - b.y + 0.25;
      b.vy = Math.sqrt(2 * PLAYER.gravity * h);
      b.vx = -sin * 2.5; b.vz = -cos * 2.5;
      p.mantled = true;
      this.events.emit('mantle', {});
      return;
    }
  }

  /** Raio do jogador: bot mais próximo (cabeça/corpo) ou bloco. */
  traceShot(e: V3, dx: number, dy: number, dz: number, range: number): { dist: number; bot: Bot | null; head: boolean; block: boolean } {
    let best = range, bot: Bot | null = null, head = false;
    for (const b of this.bots) {
      if (!b.alive) continue;
      const bx = b.body.x - e.x, bz = b.body.z - e.z;
      if (bx * bx + bz * bz > (range + 2) ** 2) continue;
      const box = botBoxes(b);
      const th = rayAabb(e.x, e.y, e.z, dx, dy, dz, box.head[0], box.head[1], box.head[2], box.head[3], box.head[4], box.head[5]);
      if (th >= 0 && th < best) { best = th; bot = b; head = true; }
      const tb = rayAabb(e.x, e.y, e.z, dx, dy, dz, box.body[0], box.body[1], box.body[2], box.body[3], box.body[4], box.body[5]);
      if (tb >= 0 && tb < best - 1e-6) { best = tb; bot = b; head = false; }
    }
    const v = raycastVoxels(this.world, e.x, e.y, e.z, dx, dy, dz, best, this.hit);
    if (v && v.dist <= best) return { dist: v.dist, bot: null, head: false, block: true };
    return { dist: best, bot, head, block: false };
  }

  /** Dano a um bot. Devolve true se morreu. */
  damageBot(b: Bot, dmg: number, head: boolean, weapon: string, explosive: boolean): boolean {
    if (!b.alive) return false;
    b.health -= dmg;
    // Leva um tiro: fica a saber onde o jogador está
    b.lastX = this.player.body.x;
    b.lastZ = this.player.body.z;
    b.seeT = Math.max(b.seeT, 0.15);
    b.flinch = BOT.flinch;
    if (b.health > 0) return false;
    b.alive = false;
    b.headKill = head;
    b.deathT = 0;
    let points = SCORE.kill + (head ? SCORE.headshot : 0) + (explosive ? SCORE.explosiveKill : 0);
    points = Math.round(points * (1 + this.stats.wave * 0.05));
    this.stats.kills++;
    if (head) this.stats.headshots++;
    this.addScore(points, head ? 'Tiro na cabeça' : explosive ? 'Explosão' : 'Abatido');
    const at = { x: b.body.x, y: b.body.y, z: b.body.z };
    this.events.emit('kill', { botId: b.id, head, weapon, points, explosive, at });
    if (this.rng.chance(0.45)) this.pickups.push({ x: at.x, y: at.y, z: at.z, t: 0, alive: true });
    return true;
  }

  damagePlayer(amount: number, fromX: number, fromZ: number, killer: number): void {
    const p = this.player;
    if (!p.alive) return;
    p.health -= amount;
    p.hurtT = 0;
    this.events.emit('damage', { amount, fromX, fromZ, health: Math.max(0, p.health) });
    if (p.health <= 0) {
      p.health = 0;
      p.alive = false;
      this.events.emit('death', { killer });
    }
  }

  addScore(points: number, reason: string): void {
    this.stats.score += points;
    this.events.emit('score', { points, reason });
  }

  private onBlockBroken(x: number, y: number, z: number, id: number): void {
    this.events.emit('blockBroken', { x, y, z, id });
    this.nav.invalidate();
  }

  // ------------------------------------------------------------------ bots

  private updateNav(dt: number): void {
    this.navT -= dt;
    if (this.navT > 0 || !this.player.alive) return;
    this.navT = BOT.repath;
    const b = this.player.body;
    this.nav.build(b.x, b.y, b.z);
  }

  /**
   * Diretor de combate: só os N inimigos mais próximos que te veem podem disparar ao mesmo tempo
   * (quem já está a meio de uma rajada tem prioridade). Os outros manobram. Mantém os tiroteios
   * legíveis em vez de fogo cruzado impossível de responder.
   */
  private readonly shooters = new Set<number>();
  private pickShooters(): void {
    this.shooters.clear();
    const pb = this.player.body;
    const max = Math.round(lerp(BOT.maxShooters[0], BOT.maxShooters[1], this.difficulty));
    const cands = this.bots
      .filter((b) => b.alive && b.canSee && b.reloadT <= 0)
      .map((b) => ({ id: b.id, k: Math.hypot(b.body.x - pb.x, b.body.z - pb.z) - (b.burst > 0 ? 100 : 0) }))
      .sort((a, b) => a.k - b.k);
    for (let i = 0; i < Math.min(max, cands.length); i++) this.shooters.add(cands[i].id);
  }

  private updateBot(bot: Bot, dt: number): void {
    const b = bot.body;
    const w = this.world;
    if (!bot.alive) {
      bot.deathT += dt;
      b.vx *= 0.9; b.vz *= 0.9;
      b.vy -= PLAYER.gravity * dt;
      moveBody(w, b, dt);
      return;
    }
    const p = this.player;
    const pb = p.body;
    const diff = this.difficulty;
    const dx = pb.x - b.x, dz = pb.z - b.z;
    const dist = Math.hypot(dx, dz);
    bot.shotT += dt;
    bot.jumpCd = Math.max(0, bot.jumpCd - dt);
    bot.flinch = Math.max(0, bot.flinch - dt);
    if (bot.reloadT > 0) {
      bot.reloadT -= dt;
      if (bot.reloadT <= 0) bot.mag = BOT.mag;
    }

    // Linha de visão (verificada 7 vezes por segundo)
    bot.losT -= dt;
    if (bot.losT <= 0) {
      bot.losT = 0.14;
      const ex = b.x, ey = b.y + BOT.eye, ez = b.z;
      bot.canSee = p.alive && dist < BOT.sight &&
        (lineOfSight(w, ex, ey, ez, pb.x, pb.y + p.eye, pb.z) || lineOfSight(w, ex, ey, ez, pb.x, pb.y + 0.9, pb.z));
    }
    if (bot.canSee) {
      bot.seeT += dt;
      bot.lastX = pb.x;
      bot.lastZ = pb.z;
    } else bot.seeT = Math.max(0, bot.seeT - dt * 2);
    bot.state = bot.canSee ? 'engage' : 'hunt';

    // Virar para o alvo (o jogador se o vê; senão para onde anda)
    let mvx = 0, mvz = 0;
    let speed = BOT.speed * lerp(0.85, 1.1, diff);
    // Em combate continua a avançar pelo caminho se o alvo está longe ou mais acima (escadas)
    const climb = pb.y - b.y > 1.5;
    if (bot.state === 'engage' && (dist > 18 || climb)) {
      const targetYaw = Math.atan2(-dx, -dz);
      bot.yaw = turn(bot.yaw, targetYaw, dt * 7);
      bot.pitch = Math.atan2(pb.y + 1.2 - (b.y + BOT.eye), dist);
      const dir = this.navDir(bot);
      mvx = dir[0]; mvz = dir[1];
      speed *= 0.8;
      this.botShoot(bot, dist, dt);
    } else if (bot.state === 'engage') {
      const targetYaw = Math.atan2(-dx, -dz);
      bot.yaw = turn(bot.yaw, targetYaw, dt * 7);
      const dy = pb.y + 1.2 - (b.y + BOT.eye);
      bot.pitch = Math.atan2(dy, dist);
      // Afasta-se lateralmente, aproxima-se se estiver longe
      bot.strafeT -= dt;
      if (bot.strafeT <= 0 || b.blocked) { bot.strafe = this.rng.chance(0.5) ? 1 : -1; bot.strafeT = this.rng.range(0.8, 2); }
      const fx = dx / (dist || 1), fz = dz / (dist || 1);
      const adv = dist > 20 ? 0.7 : dist < 7 ? -0.5 : 0;
      mvx = fx * adv + -fz * bot.strafe * 0.55;
      mvz = fz * adv + fx * bot.strafe * 0.55;
      speed *= 0.65;
      this.botShoot(bot, dist, dt);
    } else {
      const dir = this.navDir(bot);
      mvx = dir[0]; mvz = dir[1];
      if (mvx || mvz) bot.yaw = turn(bot.yaw, Math.atan2(-mvx, -mvz), dt * 8);
      bot.pitch *= 0.9;
    }

    // Separação entre bots
    for (const o of this.bots) {
      if (o === bot || !o.alive) continue;
      const ox = b.x - o.body.x, oz = b.z - o.body.z;
      const d2 = ox * ox + oz * oz;
      if (d2 < 0.81 && d2 > 1e-6) { const d = Math.sqrt(d2); mvx += (ox / d) * 0.8; mvz += (oz / d) * 0.8; }
    }
    const ml = Math.hypot(mvx, mvz);
    if (ml > 1) { mvx /= ml; mvz /= ml; }
    const k = Math.min(1, dt * 10);
    b.vx += (mvx * speed - b.vx) * k;
    b.vz += (mvz * speed - b.vz) * k;
    if (b.blocked && b.onGround && bot.jumpCd <= 0 && ml > 0.2) { b.vy = PLAYER.jump; bot.jumpCd = 0.6; }
    b.vy -= PLAYER.gravity * dt;
    const px = b.x, pz = b.z;
    moveBody(w, b, dt);
    const moved = Math.hypot(b.x - px, b.z - pz);
    bot.walk += moved;
    // Preso: tenta saltar / mudar de direção
    if (ml > 0.3 && moved < speed * dt * 0.2) {
      bot.stuckT += dt;
      if (bot.stuckT > 1.2 && b.onGround) { b.vy = PLAYER.jump; bot.stuckT = 0; bot.strafe *= -1; }
    } else bot.stuckT = 0;
    if (b.y < -5) { bot.alive = false; bot.deathT = 4; }
  }

  /** Direção (unitária) do próximo passo no campo de fluxo; salta se o passo sobe. */
  private navDir(bot: Bot): [number, number] {
    const b = bot.body;
    const c = this.nav.cellBelow(b.x, b.y, b.z);
    const next = c ? this.nav.next(c[0], c[1], c[2]) : null;
    let tx: number, tz: number;
    if (next) {
      tx = next[0] + 0.5; tz = next[2] + 0.5;
      if (next[1] > c![1] && b.onGround && bot.jumpCd <= 0) { b.vy = PLAYER.jump; bot.jumpCd = 0.4; }
    } else {
      tx = bot.lastX; tz = bot.lastZ;
    }
    const mx = tx - b.x, mz = tz - b.z;
    const m = Math.hypot(mx, mz);
    return m > 0.05 ? [mx / m, mz / m] : [0, 0];
  }

  private botShoot(bot: Bot, dist: number, dt: number): void {
    const diff = this.difficulty;
    const reaction = lerp(BOT.reaction[0], BOT.reaction[1], diff);
    if (bot.seeT < reaction) return;
    // Atordoado, a recarregar ou à espera de vez (diretor de combate): continua a manobrar
    if (bot.flinch > 0 || bot.reloadT > 0 || !this.shooters.has(bot.id)) return;
    bot.fireT -= dt;
    if (bot.fireT > 0) return;
    if (bot.burst <= 0) {
      bot.burst = this.rng.int(3, 5);
    }
    bot.burst--;
    bot.fireT = bot.burst > 0 ? 0.11 : this.rng.range(0.8, 1.3) * lerp(BOT.burstGap[0], BOT.burstGap[1], diff) / 0.7;
    bot.shotT = 0;
    if (--bot.mag <= 0) { bot.reloadT = BOT.reload; bot.burst = 0; this.events.emit('botReload', { botId: bot.id }); }
    if (this.botsPassive) return;
    const p = this.player;
    let chance = lerp(0.32, 0.55, diff) * Math.max(0.25, 1 - dist / 55);
    if (p.moving > 0.5) chance *= p.sprinting ? 0.6 : 0.75;
    if (p.crouched) chance *= 0.8;
    if (!p.body.onGround) chance *= 0.7;
    const hitPlayer = this.rng.chance(chance);
    const b = bot.body;
    const from = { x: b.x - Math.sin(bot.yaw) * 0.5, y: b.y + 1.35, z: b.z - Math.cos(bot.yaw) * 0.5 };
    const pb = p.body;
    const miss = hitPlayer ? 0 : 1;
    const to = {
      x: pb.x + miss * this.rng.range(-1.2, 1.2), y: pb.y + 1.1 + miss * this.rng.range(-0.6, 1.0), z: pb.z + miss * this.rng.range(-1.2, 1.2),
    };
    this.events.emit('botShot', { botId: bot.id, from, to, hitPlayer });
    if (hitPlayer) this.damagePlayer(lerp(BOT.damage[0], BOT.damage[1], diff), b.x, b.z, bot.id);
  }

  spawnBot(x: number, y: number, z: number): Bot {
    const bot = makeBot(this.nextBotId++, x, y, z);
    bot.lastX = this.player.body.x;
    bot.lastZ = this.player.body.z;
    bot.losT = this.rng.range(0, 0.14);
    bot.fireT = this.rng.range(0.2, 0.6);
    this.bots.push(bot);
    return bot;
  }

  // ------------------------------------------------------------------ granadas e caixas

  private updateGrenades(dt: number): void {
    const w = this.world;
    for (const g of this.grenades) {
      if (!g.alive) continue;
      g.vy -= GRENADE.gravity * dt;
      const n = 3;
      for (let i = 0; i < n; i++) {
        const s = dt / n;
        let nx = g.x + g.vx * s;
        if (w.solidAt(nx, g.y, g.z)) { g.vx *= -0.35; g.vz *= 0.7; nx = g.x; }
        g.x = nx;
        let ny = g.y + g.vy * s;
        if (w.solidAt(g.x, ny, g.z)) { g.vy = Math.abs(g.vy) > 2 ? -g.vy * 0.35 : 0; g.vx *= 0.6; g.vz *= 0.6; ny = g.y; }
        g.y = ny;
        let nz = g.z + g.vz * s;
        if (w.solidAt(g.x, g.y, nz)) { g.vz *= -0.35; g.vx *= 0.7; nz = g.z; }
        g.z = nz;
      }
      g.fuse -= dt;
      if (g.fuse <= 0) {
        g.alive = false;
        this.explode(g.x, g.y, g.z);
      }
    }
    this.grenades = this.grenades.filter((g) => g.alive);
  }

  explode(x: number, y: number, z: number): void {
    const r = GRENADE.radius;
    const w = this.world;
    this.events.emit('explosion', { at: { x, y, z }, radius: r });
    // Blocos
    const ri = Math.ceil(r);
    for (let dy = -ri; dy <= ri; dy++) for (let dz = -ri; dz <= ri; dz++) for (let dx = -ri; dx <= ri; dx++) {
      const bx = Math.floor(x) + dx, by = Math.floor(y) + dy, bz = Math.floor(z) + dz;
      const d = Math.hypot(bx + 0.5 - x, by + 0.5 - y, bz + 0.5 - z);
      if (d > r) continue;
      const id = w.get(bx, by, bz);
      if (!id || !Number.isFinite(BLOCKS[id].hp)) continue;
      const broken = w.hit(bx, by, bz, GRENADE.damage * (1 - d / (r + 0.6)) * 1.6);
      if (broken) this.onBlockBroken(bx, by, bz, broken);
    }
    // Bots
    for (const b of this.bots) {
      if (!b.alive) continue;
      const cy = b.body.y + 0.9;
      const d = Math.hypot(b.body.x - x, cy - y, b.body.z - z);
      if (d > r + 1) continue;
      if (d > 1.5 && !lineOfSight(w, x, y + 0.2, z, b.body.x, cy, b.body.z)) continue;
      this.damageBot(b, GRENADE.damage * (1 - (d / (r + 1.4)) ** 2), false, 'grenade', true);
    }
    // Jogador (dano reduzido)
    const pb = this.player.body;
    const d = Math.hypot(pb.x - x, pb.y + 0.9 - y, pb.z - z);
    if (d < r + 1 && (d < 1.5 || lineOfSight(w, x, y + 0.2, z, pb.x, pb.y + 0.9, pb.z))) {
      this.damagePlayer(GRENADE.damage * 0.5 * (1 - (d / (r + 1.4)) ** 2), x, z, 0);
    }
  }

  private updatePickups(dt: number): void {
    const pb = this.player.body;
    for (const k of this.pickups) {
      if (!k.alive) continue;
      k.t += dt;
      // Cai até ao chão
      if (!this.world.solidAt(k.x, k.y - 0.05, k.z)) k.y -= dt * 6;
      if (k.t > 45) { k.alive = false; continue; }
      if (this.player.alive && Math.hypot(pb.x - k.x, pb.z - k.z) < 1.3 && Math.abs(pb.y - k.y) < 2) {
        k.alive = false;
        let total = 0;
        for (const s of this.player.weapons) {
          const add = Math.min(s.def.mag, s.def.reserve * 2 - s.reserve);
          if (add > 0) { s.reserve += add; total += add; }
        }
        this.events.emit('pickup', { ammo: total, at: { x: k.x, y: k.y, z: k.z } });
      }
    }
    this.pickups = this.pickups.filter((k) => k.alive);
  }

  // ------------------------------------------------------------------ vagas

  private updateWaves(dt: number): void {
    if (!this.player.alive) return;
    if (this.phase === 'break') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) {
        this.stats.wave++;
        this.phase = 'fight';
        this.toSpawn = WAVES.baseCount + WAVES.perWave * (this.stats.wave - 1);
        this.spawnT = 0;
        this.events.emit('waveStart', { wave: this.stats.wave, enemies: this.toSpawn });
      }
      return;
    }
    const alive = this.bots.filter((b) => b.alive).length;
    const maxAlive = Math.round(lerp(WAVES.maxAlive[0], WAVES.maxAlive[1], this.difficulty));
    this.spawnT -= dt;
    if (this.toSpawn > 0 && alive < maxAlive && this.spawnT <= 0) {
      const s = this.pickSpawn();
      this.spawnBot(s.x + this.rng.range(-0.3, 0.3), s.y, s.z + this.rng.range(-0.3, 0.3));
      this.toSpawn--;
      this.spawnT = 0.7;
    }
    if (this.toSpawn === 0 && alive === 0) {
      const bonus = SCORE.waveBase * this.stats.wave;
      this.addScore(bonus, `Vaga ${this.stats.wave} limpa`);
      const p = this.player;
      p.grenades = Math.min(GRENADE.max, p.grenades + GRENADE.perWave);
      this.events.emit('waveClear', { wave: this.stats.wave, bonus });
      this.phase = 'break';
      this.phaseT = WAVES.breather;
    }
  }

  /** Ponto de entrada longe do jogador, de preferência fora da vista. */
  pickSpawn(): V3 {
    const pb = this.player.body;
    const w = this.world;
    const far = this.map.enemySpawns.filter((s) => Math.hypot(s.x - pb.x, s.z - pb.z) >= WAVES.spawnMinDist);
    const hidden = far.filter((s) => !lineOfSight(w, s.x, s.y + 1.6, s.z, pb.x, pb.y + this.player.eye, pb.z));
    const pool = hidden.length ? hidden : far.length ? far : this.map.enemySpawns;
    return this.rng.pick(pool);
  }
}

function turn(a: number, b: number, k: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, k);
}
