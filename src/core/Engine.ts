import * as THREE from 'three';
import { SIM } from '../config';
import { Audio, type Sound } from '../audio/Audio';
import { Game } from '../game/Game';
import { emptyInput, type V3 } from '../game/types';
import { InputManager } from '../input/InputManager';
import { Renderer, type CameraState } from '../render/Renderer';
import type { ViewState } from '../render/ViewModel';
import { UI } from '../ui/UI';
import { BLOCKS } from '../world/blocks';
import { Save, type Settings } from './Save';

type State = 'loading' | 'menu' | 'playing' | 'paused' | 'dying' | 'gameover';

const MOUSE_K = 0.0022;
const TOUCH_K = 0.0048;
const tmpColor = new THREE.Color();

/**
 * Liga tudo: simulação em passo fixo, olhar por frame, câmara interpolada, eventos do jogo →
 * efeitos/som/HUD/vibração, estados (menu, a jogar, pausa, morte, fim) e definições.
 */
export class Engine {
  readonly game = new Game();
  readonly renderer: Renderer;
  readonly input: InputManager;
  readonly audio = new Audio();
  readonly ui = new UI();
  readonly save: Save;
  state: State = 'loading';
  private readonly canvas: HTMLCanvasElement;
  private readonly inp = emptyInput();
  private acc = 0;
  private last = 0;
  private time = 0;
  private fps = 60;
  private touch: boolean;
  private prevEye: V3 = { x: 0, y: 0, z: 0 };
  private curEye: V3 = { x: 0, y: 0, z: 0 };
  private cam: CameraState = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fov: 70, shake: 0, roll: 0 };
  private vs: ViewState = {
    weapon: 0, ads: 0, reload: -1, switchT: 0, sprint: false, moving: 0, onGround: true, crouched: false, lookDX: 0, lookDY: 0,
  };
  private roll = 0;
  private deathT = 0;
  private mapDirtyT = -1;
  private debrisBudget = 0;
  private gameSeed = 1;
  private record = false;
  /** Assistência de mira (toque): arrasto ao fazer mira. */
  private prevAds = 0;
  private snapT = 0;
  private snapBot = -1;
  /** Resolução dinâmica. */
  private perfT = 0;
  private perfFrames = 0;
  private perfGood = 0;
  private heartT = 0;

  constructor() {
    this.canvas = document.getElementById('game') as HTMLCanvasElement;
    this.touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches;
    this.save = new Save(this.touch);
    this.renderer = new Renderer(this.canvas, this.save.settings.quality);
    this.input = new InputManager(this.canvas, this.ui.touch, {
      onPause: () => this.pause(),
      onGesture: () => this.audio.unlock(),
    });
    this.input.touchMode = this.touch;
    document.body.classList.toggle('touch', this.touch);
    window.addEventListener('pointerdown', (e) => {
      // Muda para o modo tátil se o primeiro toque for com o dedo (ex.: portátil com ecrã tátil)
      const t = e.pointerType === 'touch';
      if (t !== this.touch && (this.state === 'menu' || this.state === 'gameover')) this.setTouch(t);
      this.audio.unlock();
    }, { capture: true });
    this.bindUi();
    this.applySettings(this.save.settings);
    this.wireEvents();
    window.addEventListener('resize', () => this.onResize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.pause(); this.audio.suspend(); } else this.audio.resume();
    });
    this.onResize();
  }

  private setTouch(t: boolean): void {
    this.touch = t;
    this.input.touchMode = t;
    document.body.classList.toggle('touch', t);
  }

  async boot(): Promise<void> {
    const tick = () => new Promise((r) => requestAnimationFrame(() => r(null)));
    this.ui.setLoading(0.15, 'A gerar a cidade…');
    await tick();
    this.game.reset(1, 7);
    this.ui.setLoading(0.55, 'A construir os blocos…');
    await tick();
    this.renderer.setWorld(this.game.world);
    this.renderer.worldMesh.update(9999);
    this.ui.buildMap(this.game.world);
    this.ui.setLoading(1, 'Pronto');
    await tick();
    this.toMenu();
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }

  // ---------------------------------------------------------------- UI

  private bindUi(): void {
    const on = (id: string, fn: () => void) => document.getElementById(id)!.addEventListener('click', () => { this.audio.unlock(); this.audio.play('click'); fn(); });
    on('btn-play', () => this.start());
    on('btn-settings', () => this.ui.show('settings'));
    on('btn-help', () => this.ui.show('help'));
    on('btn-help-back', () => this.ui.show('menu'));
    on('btn-settings-back', () => this.ui.show(this.ui.settingsBack));
    on('btn-resume', () => this.resume());
    on('btn-restart', () => this.start());
    on('btn-p-settings', () => this.ui.show('settings'));
    on('btn-quit', () => this.toMenu());
    on('btn-again', () => this.start());
    on('btn-go-menu', () => this.toMenu());
    document.getElementById('pause-btn')!.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.pause(); });
    this.ui.bindSettings(this.save.settings);
    this.ui.onSettings = (s) => { this.applySettings(s); this.save.write(); };
  }

  private applySettings(s: Settings): void {
    this.audio.setVolume(s.volume);
    this.renderer.applyQuality(s.quality);
    if (!s.dynRes) this.renderer.setResScale(1);
  }

  /** Ajusta a resolução para manter ~60 fps (avaliado a cada segundo). */
  private dynamicResolution(dt: number): void {
    if (!this.save.settings.dynRes) return;
    this.perfT += dt;
    this.perfFrames++;
    if (this.perfT < 1) return;
    const fps = this.perfFrames / this.perfT;
    this.perfT = 0;
    this.perfFrames = 0;
    const r = this.renderer;
    if (fps < 47) { r.setResScale(r.resScale - 0.1); this.perfGood = 0; }
    else if (fps > 57 && ++this.perfGood >= 3) { r.setResScale(r.resScale + 0.05); this.perfGood = 0; }
  }

  /**
   * Assistência de mira no telemóvel, como nos FPS móveis: a vista abranda sobre um inimigo e,
   * ao começar a fazer mira, puxa suavemente para o inimigo visível mais perto do centro.
   */
  private aimAssist(dt: number): number {
    const g = this.game, p = g.player;
    if (!this.touch || !this.save.settings.aimAssist) return 1;
    const e = g.eyePos();
    const started = p.ads > 0 && this.prevAds === 0;
    this.prevAds = p.ads;
    if (started) {
      let best = 0.22, id = -1;
      for (const b of g.bots) {
        if (!b.alive || !b.canSee) continue;
        const [ey, ep] = this.anglesTo(e, b.body.x, b.body.y + 1.1, b.body.z);
        const d = Math.hypot(b.body.x - e.x, b.body.z - e.z);
        const err = Math.hypot(wrap(ey - p.yaw), ep - p.pitch);
        if (d < 45 && err < best) { best = err; id = b.id; }
      }
      if (id >= 0) { this.snapBot = id; this.snapT = 0.22; }
    }
    if (this.snapT > 0) {
      this.snapT -= dt;
      const b = g.bots.find((x) => x.id === this.snapBot && x.alive);
      if (b && p.ads > 0) {
        const [ty, tp] = this.anglesTo(e, b.body.x, b.body.y + 1.1, b.body.z);
        const k = Math.min(1, dt / 0.22) * 0.9;
        p.yaw += wrap(ty - p.yaw) * k;
        p.pitch += (tp - p.pitch) * k;
      } else this.snapT = 0;
    }
    // Abrandar sobre um inimigo
    const cp = Math.cos(p.pitch);
    const tr = g.traceShot(e, -Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp, 80);
    return tr.bot ? 0.5 : 1;
  }

  private anglesTo(e: V3, x: number, y: number, z: number): [number, number] {
    const dx = x - e.x, dy = y - e.y, dz = z - e.z;
    return [Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz))];
  }

  private onResize(): void {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.resize(w, h);
    const portrait = this.touch && h > w;
    document.getElementById('rotate')!.classList.toggle('hidden', !(portrait && this.state === 'playing'));
  }

  private toMenu(): void {
    this.state = 'menu';
    this.input.setEnabled(false);
    this.input.unlock();
    this.ui.setHud(false, this.touch);
    this.ui.setBest(this.save.data.best, this.save.data.bestWave);
    this.ui.show('menu');
    this.audio.ambience(false);
    this.renderer.view.visible = false;
    // Cidade vazia de fundo
    if (this.game.bots.length || this.game.stats.wave) {
      this.game.reset(1, 7);
      this.renderer.setWorld(this.game.world);
      this.ui.buildMap(this.game.world);
    }
    this.onResize();
  }

  start(): void {
    this.gameSeed = (Date.now() & 0xffff) + 1;
    this.game.reset(this.gameSeed, 7);
    this.renderer.setWorld(this.game.world);
    this.ui.buildMap(this.game.world);
    this.ui.resetHud();
    this.input.resetToggles();
    this.input.takeLook();
    this.acc = 0;
    this.deathT = 0;
    this.roll = 0;
    this.curEye = this.prevEye = this.game.eyePos();
    this.renderer.view.visible = true;
    this.state = 'playing';
    this.ui.show('none');
    this.ui.setHud(true, this.touch);
    this.input.setEnabled(true);
    this.audio.unlock();
    this.audio.ambience(true);
    if (this.touch) this.enterFullscreen();
    else this.input.lock();
    this.ui.showBanner('VOXEL OPS', 'AGUENTA AS VAGAS', 2.4);
    this.onResize();
  }

  private enterFullscreen(): void {
    const d = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    try {
      if (!document.fullscreenElement) {
        const r = d.requestFullscreen?.({ navigationUI: 'hide' }) ?? d.webkitRequestFullscreen?.();
        void Promise.resolve(r).then(() => {
          const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
          return o?.lock?.('landscape');
        }).catch(() => undefined);
      }
    } catch { /* sem suporte (iOS) */ }
  }

  pause(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.setEnabled(false);
    this.input.unlock();
    this.ui.show('pause');
    this.audio.ambience(false);
    this.onResize();
  }

  resume(): void {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.ui.show('none');
    this.input.takeLook();
    this.input.setEnabled(true);
    if (!this.touch) this.input.lock();
    this.audio.ambience(true);
    this.last = performance.now();
    this.onResize();
  }

  private gameOver(): void {
    this.state = 'gameover';
    this.input.setEnabled(false);
    this.input.unlock();
    this.record = this.save.record(this.game.stats.score, this.game.stats.wave);
    this.ui.gameOver(this.game, this.record);
    this.ui.setHud(false, this.touch);
    this.ui.show('gameover');
    this.audio.ambience(false);
  }

  // ---------------------------------------------------------------- eventos

  private vibrate(ms: number | number[]): void {
    if (this.touch && this.save.settings.haptics) navigator.vibrate?.(ms);
  }

  /** Distância e pan estéreo de um ponto em relação ao jogador. */
  private spatial(x: number, z: number): [number, number] {
    const p = this.game.player;
    const vx = x - p.body.x, vz = z - p.body.z;
    const d = Math.hypot(vx, vz);
    const right = vx * Math.cos(p.yaw) - vz * Math.sin(p.yaw);
    return [d, d > 0.5 ? right / d : 0];
  }

  private muzzle(): V3 {
    const p = this.game.player;
    const e = this.game.eyePos();
    const cp = Math.cos(p.pitch);
    const fx = -Math.sin(p.yaw) * cp, fy = Math.sin(p.pitch), fz = -Math.cos(p.yaw) * cp;
    const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
    const side = 0.16 * (1 - p.ads);
    return { x: e.x + fx * 0.7 + rx * side, y: e.y + fy * 0.7 - 0.12 * (1 - p.ads) - 0.04, z: e.z + fz * 0.7 + rz * side };
  }

  private wireEvents(): void {
    const ev = this.game.events;
    const fx = this.renderer.effects;
    const live = () => this.state === 'playing' || this.state === 'dying';

    ev.on('shot', (s) => {
      if (!live()) return;
      const kind = this.game.weapon.def.kind;
      if (s.weapon === this.lastShotWeapon && this.game.stats.time === this.lastShotTime) {
        // Chumbos da caçadeira: um só som e coice
      } else {
        this.audio.play(s.weapon as Sound);
        this.renderer.view.fire(kind === 'sniper' ? 1.6 : kind === 'shotgun' ? 1.3 : kind === 'pistol' ? 0.6 : 0.45);
        this.renderer.shake(kind === 'sniper' ? 0.35 : kind === 'shotgun' ? 0.3 : 0.08);
        if (kind !== 'rifle') this.vibrate(18);
      }
      const first = !(s.weapon === this.lastShotWeapon && this.game.stats.time === this.lastShotTime);
      this.lastShotWeapon = s.weapon;
      this.lastShotTime = this.game.stats.time;
      if (first && kind !== 'shotgun' && this.game.player.ads < 0.5) {
        // Cartucho ejetado para a direita
        const p = this.game.player, e = this.game.eyePos();
        const fx0 = -Math.sin(p.yaw), fz0 = -Math.cos(p.yaw), rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
        fx.burst(e.x + fx0 * 0.45 + rx * 0.2, e.y - 0.12, e.z + fz0 * 0.45 + rz * 0.2,
          { count: 1, color: tmpColor.set('#d8ad3e'), speed: 3, life: 0.7, size: 0.035, gravity: 16, dir: { x: rx, y: 0.9, z: rz }, spread: 0.3 });
      }
      const m = this.muzzle();
      if (Math.random() < (kind === 'shotgun' ? 0.35 : 0.7)) fx.tracer(m.x, m.y, m.z, s.to.x, s.to.y, s.to.z, tmpColor.set('#ffd58a'), 0.05);
      const n = s.normal;
      if (s.hit === 'block') {
        const c = tmpColor.set(BLOCKS[s.block]?.color ?? 0x888888);
        fx.burst(s.to.x + n.x * 0.02, s.to.y + n.y * 0.02, s.to.z + n.z * 0.02, { count: 6, color: c, speed: 3.5, life: 0.5, size: 0.07, gravity: 14, dir: n, spread: 0.8 });
        fx.burst(s.to.x, s.to.y, s.to.z, { count: 2, color: tmpColor.set('#c9b89a'), speed: 0.6, life: 0.9, size: 0.3, gravity: -0.5, dir: n, spread: 0.6, smoke: true, drag: 2 });
        fx.burst(s.to.x, s.to.y, s.to.z, { count: 3, color: tmpColor.set('#ffd070'), speed: 6, life: 0.12, size: 0.04, gravity: 0, dir: n, spread: 0.9 });
        const [d, pan] = this.spatial(s.to.x, s.to.z);
        if (d > 4) this.audio.playAt('impact', d, pan);
      } else if (s.hit === 'bot') {
        fx.burst(s.to.x, s.to.y, s.to.z, { count: 9, color: tmpColor.set('#8a1a12'), speed: 3, life: 0.45, size: 0.07, gravity: 12, dir: n, spread: 0.7 });
      }
    });

    ev.on('botShot', (s) => {
      if (!live()) return;
      // Bala que falha continua para lá do jogador
      let tx = s.to.x, ty = s.to.y, tz = s.to.z;
      if (!s.hitPlayer) {
        const dx = tx - s.from.x, dy = ty - s.from.y, dz = tz - s.from.z;
        const l = Math.hypot(dx, dy, dz) || 1;
        tx += (dx / l) * 25; ty += (dy / l) * 25; tz += (dz / l) * 25;
      }
      fx.tracer(s.from.x, s.from.y, s.from.z, tx, ty, tz, tmpColor.set('#ffb25a'), 0.07);
      fx.flash(s.from.x, s.from.y, s.from.z, 0.6, 0.05);
      const [d, pan] = this.spatial(s.from.x, s.from.z);
      this.audio.playAt('enemyShot', d, pan);
    });

    ev.on('hitmarker', (h) => {
      this.ui.hit(h.head, h.kill);
      this.audio.play(h.head ? 'headshot' : 'hit');
    });
    ev.on('kill', (k) => {
      this.ui.kill(k.head, k.weapon === 'grenade' ? 'GRANADA' : this.game.player.weapons.find((w) => w.def.id === k.weapon)?.def.name ?? k.weapon, k.points, k.explosive);
      this.audio.play('kill');
      this.vibrate(30);
    });
    ev.on('damage', (d) => {
      this.ui.damageFrom(d.fromX, d.fromZ);
      this.audio.play('hurt');
      this.renderer.shake(0.18 + d.amount / 100);
      this.vibrate(40);
    });
    ev.on('death', () => {
      this.state = 'dying';
      this.deathT = 0;
      this.input.setEnabled(false);
      this.renderer.view.visible = false;
      this.vibrate([80, 40, 120]);
    });
    ev.on('explosion', (e) => {
      const { x, y, z } = e.at;
      fx.flash(x, y + 0.3, z, 5, 0.18, '#ffd28a');
      fx.burst(x, y, z, { count: 60, color: tmpColor.set('#ffb040'), speed: 12, life: 0.35, size: 0.12, gravity: 4, spread: 1, drag: 3 });
      fx.burst(x, y + 0.5, z, { count: 26, color: tmpColor.set('#5a5045'), speed: 3, life: 2.4, size: 1.3, gravity: -1.2, spread: 1, drag: 1.4, smoke: true });
      fx.burst(x, y + 0.2, z, { count: 18, color: tmpColor.set('#3b3128'), speed: 9, life: 1.2, size: 0.12, gravity: 20, dir: { x: 0, y: 1, z: 0 }, spread: 0.9 });
      const [d, pan] = this.spatial(x, z);
      this.audio.playAt('explosion', d, pan);
      this.renderer.shake(Math.max(0, 1 - d / 30) * 1.1);
      if (d < 20) this.vibrate(70);
    });
    ev.on('blockBroken', (b) => {
      this.renderer.worldMesh.blockChanged(b.x, b.z);
      if (this.mapDirtyT < 0) this.mapDirtyT = 0.4;
      if (this.debrisBudget <= 0) return;
      this.debrisBudget -= 1;
      const c = tmpColor.set(BLOCKS[b.id]?.color ?? 0x888888);
      fx.burst(b.x + 0.5, b.y + 0.5, b.z + 0.5, { count: 10, color: c, speed: 4, life: 1.1, size: 0.16, gravity: 18, spread: 1 });
      fx.burst(b.x + 0.5, b.y + 0.5, b.z + 0.5, { count: 2, color: c.lerp(tmpColor.set('#cbbba0'), 0.6), speed: 0.8, life: 1.4, size: 0.8, gravity: -0.4, spread: 1, smoke: true, drag: 1.5 });
    });
    ev.on('waveStart', (w) => {
      this.ui.showBanner(`VAGA ${w.wave}`, `${w.enemies} HOSTIS A CHEGAR`);
      this.audio.play('wave');
    });
    ev.on('waveClear', (w) => {
      this.ui.showBanner('VAGA LIMPA', `BÓNUS +${w.bonus}${w.wave > 0 ? ' · +1 GRANADA' : ''}`);
      this.audio.play('waveClear');
    });
    ev.on('pickup', (p) => { this.ui.popup(`+${p.ammo}`, 'MUNIÇÃO'); this.audio.play('pickup'); });
    ev.on('reload', () => this.audio.play('reload'));
    ev.on('reloaded', () => this.audio.play('reloaded'));
    ev.on('empty', () => this.audio.play('empty'));
    ev.on('switch', () => this.audio.play('switch'));
    ev.on('grenadeThrow', () => this.audio.play('throw'));
    ev.on('step', () => this.audio.play('step'));
    ev.on('jump', () => this.audio.play('jump'));
    ev.on('land', () => { this.audio.play('land'); this.renderer.shake(0.12); });
    ev.on('mantle', () => { this.audio.play('mantle'); this.renderer.shake(0.1); });
  }

  private lastShotWeapon = '';
  private lastShotTime = -1;

  // ---------------------------------------------------------------- ciclo

  private frame(now: number): void {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.time += dt;
    if (dt > 0) this.fps += (1 / dt - this.fps) * 0.05;
    this.debrisBudget = 14;
    const g = this.game;
    const p = g.player;
    const s = this.save.settings;
    let lookDX = 0, lookDY = 0;

    if (this.state === 'playing' || this.state === 'dying') {
      if (this.state === 'playing') {
        // Olhar: aplicado por frame (sem latência do passo fixo), mais lento em mira
        const look = this.input.takeLook();
        lookDX = look.dx; lookDY = look.dy;
        const zoom = 1 + (g.weapon.def.zoom - 1) * p.ads;
        const k = (this.touch ? TOUCH_K * s.touchSens : MOUSE_K * s.sens) / zoom ** 0.85 * this.aimAssist(dt);
        p.yaw -= look.dx * k;
        p.pitch -= look.dy * k * (s.invertY ? -1 : 1);
        p.pitch = Math.max(-1.5, Math.min(1.5, p.pitch));
      }
      this.acc += dt;
      let steps = 0;
      while (this.acc >= SIM.dt && steps < SIM.maxSteps) {
        this.input.frame(this.inp, steps === 0);
        if (this.state === 'dying') Object.assign(this.inp, emptyInput());
        this.prevEye = this.curEye;
        g.step(this.inp);
        this.curEye = g.eyePos();
        this.acc -= SIM.dt;
        steps++;
      }
      if (steps === SIM.maxSteps) this.acc = 0;
      // Batimento cardíaco com pouca vida
      if (this.state === 'playing' && p.health < 35) {
        this.heartT -= dt;
        if (this.heartT <= 0) { this.audio.play('heartbeat'); this.heartT = 0.85; }
      } else this.heartT = 0;
      if (this.state === 'playing') this.dynamicResolution(dt);
      if (this.state === 'dying') {
        this.deathT += dt;
        if (this.deathT > 2.2) this.gameOver();
      }
      if (this.mapDirtyT >= 0) {
        this.mapDirtyT -= dt;
        if (this.mapDirtyT < 0) this.ui.buildMap(g.world);
      }
    }

    // Câmara
    const cam = this.cam;
    if (this.state === 'menu' || this.state === 'loading') {
      const t = this.time * 0.05;
      const R = 52, cx = g.world.sx / 2, cz = g.world.sz / 2;
      cam.x = cx + Math.sin(t) * R; cam.z = cz + Math.cos(t) * R; cam.y = 30;
      cam.yaw = t; cam.pitch = -0.42; cam.roll = 0; cam.shake = 0;
      cam.fov = this.vfov(70);
    } else if (this.state !== 'gameover') {
      const a = this.state === 'paused' ? 1 : Math.min(1, this.acc / SIM.dt);
      cam.x = this.prevEye.x + (this.curEye.x - this.prevEye.x) * a;
      cam.y = this.prevEye.y + (this.curEye.y - this.prevEye.y) * a;
      cam.z = this.prevEye.z + (this.curEye.z - this.prevEye.z) * a;
      const off = g.aimOffset();
      cam.yaw = p.yaw + off.yaw;
      cam.pitch = p.pitch + off.pitch;
      // Inclinação ligeira ao andar de lado
      this.roll += (-this.inp.moveX * 0.018 * (1 - p.ads) - this.roll) * Math.min(1, dt * 8);
      cam.roll = this.roll;
      if (this.state === 'dying') {
        const d = Math.min(1, this.deathT / 0.7);
        cam.y -= (p.eye - 0.25) * d * d;
        cam.roll = d * 0.9;
        cam.pitch = p.pitch * (1 - d) + 0.2 * d;
      }
      const zoom = 1 + (g.weapon.def.zoom - 1) * p.ads;
      cam.fov = this.vfov(s.fov) / zoom;
      cam.shake = 0;
    }

    // Arma na mão
    const ws = g.weapon;
    const vs = this.vs;
    vs.weapon = p.current;
    vs.ads = p.ads;
    vs.reload = ws.reloading > 0 ? 1 - ws.reloading / ws.def.reload : -1;
    vs.switchT = p.switchT;
    vs.sprint = p.sprinting;
    vs.moving = p.moving;
    vs.onGround = p.body.onGround;
    vs.crouched = p.crouched;
    vs.lookDX = lookDX;
    vs.lookDY = lookDY;
    if (this.state === 'playing') this.renderer.view.visible = !(ws.def.kind === 'sniper' && p.ads > 0.9);

    this.renderer.update(this.state === 'paused' || this.state === 'gameover' ? 0 : dt, g, cam, vs, this.time);
    if (this.state === 'playing' || this.state === 'dying') this.ui.update(dt, g, this.fps, { ...s, fov: cam.fov });
  }

  /** O FOV das definições é horizontal (como nos FPS de PC); o Three.js usa vertical. */
  private vfov(h: number): number {
    const aspect = Math.max(1, window.innerWidth / Math.max(1, window.innerHeight));
    return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(h) / 2) / aspect));
  }
}

/** Diferença de ângulos em [-π, π]. */
function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
