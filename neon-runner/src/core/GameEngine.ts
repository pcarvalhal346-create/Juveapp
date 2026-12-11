import * as THREE from 'three';
import { AudioManager } from '../audio/AudioManager';
import { PLAYER, SIM } from '../config';
import { AutoPilot } from '../game/AutoPilot';
import { Simulation } from '../game/Simulation';
import { createPlayer } from '../game/PlayerController';
import { emptyInput, type DeathReason, type GameEvents } from '../game/types';
import { dailyKey, dailySeed, randomSeed } from '../meta/Daily';
import { FLAG_GROUND, FLAG_SLIDE, FLAG_WALL, GhostPlayback, GhostRecorder, type GhostFrame } from '../meta/Ghost';
import { OnlineLeaderboard, rankOnline } from '../meta/Leaderboard';
import type { RunStats } from '../meta/Progression';
import { itemById, suitColors, trailColor } from '../meta/Shop';
import { InputManager } from '../input/InputManager';
import { PALETTE } from '../render/materials';
import { QualityManager, type QualityProfile } from '../render/QualityManager';
import { Renderer } from '../render/Renderer';
import { SaveManager, type GhostSave, type Settings } from '../save/SaveManager';
import { UIManager, type BoardTab, type Screen } from '../ui/UIManager';
import { EventBus } from './EventBus';
import { FixedTimestep } from './FixedTimestep';

export type GameState = 'menu' | 'playing' | 'paused' | 'countdown' | 'dying' | 'gameover';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
}

const COUNTDOWN = 1.2;
const DYING_TIME = 1.1;

const WHITE = new THREE.Color(1, 1, 1);
const tmpColor = new THREE.Color();

/** Como é jogada a partida atual: semente, desafio diário e fantasma. */
interface RunMode {
  seed: number;
  daily: string | null;
  ghost: GhostSave | null;
}

/**
 * Orquestrador: máquina de estados (menu → playing ⇄ paused/countdown → dying → gameover),
 * ciclo principal com passo fixo + interpolação, e ligação por eventos entre simulação,
 * render, partículas, áudio, vibração, UI e gravação.
 */
export class GameEngine {
  state: GameState = 'menu';
  readonly events = new EventBus<GameEvents>();
  readonly sim = new Simulation(this.events);
  private readonly demo = new AutoPilot(this.sim);
  private readonly timestep = new FixedTimestep(SIM.dt, SIM.maxStepsPerFrame, SIM.maxFrameTime);
  private readonly frameInput = emptyInput();
  readonly save = new SaveManager();
  readonly audio = new AudioManager();
  readonly ui: UIManager;
  readonly input: InputManager;
  readonly renderer: Renderer;
  readonly quality: QualityManager;
  private time = 0;
  private lastNow = 0;
  private stateT = 0;
  private demoDeadT = 0;
  private groundY = 0;
  private emitAcc = 0;
  private lastMult = 1;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private rotateIgnored = false;
  private screenBeforeRotate: Screen | null = null;
  private installPrompt: InstallPromptEvent | null = null;
  private running = false;
  private mode: RunMode = { seed: 1, daily: null, ghost: null };
  private readonly recorder = new GhostRecorder();
  private ghostPlay: GhostPlayback | null = null;
  private readonly ghostFrame: GhostFrame = { x: 0, y: 0, flags: 0 };
  private readonly ghostState = createPlayer();
  /** Fantasma da última partida (para a revanche, se for melhor do que o guardado). */
  private lastRun: { seed: number; daily: string | null; ghost: GhostSave | null } | null = null;
  readonly online = new OnlineLeaderboard();
  private readonly trail = new THREE.Color();
  private readonly trail2 = new THREE.Color();

  constructor(private readonly canvas: HTMLCanvasElement) {
    const settings = this.save.settings;
    this.quality = new QualityManager(settings.quality, (p) => this.onQuality(p), QualityManager.guessTier());
    this.renderer = new Renderer(canvas, this.quality.profile);

    this.ui = new UIManager({
      onPlay: () => this.startRun(),
      onPause: () => this.pause(),
      onResume: () => this.resume(),
      onRestart: () => this.startRun(this.mode.daily ? this.dailyMode() : { seed: randomSeed(), daily: null, ghost: null }),
      onDaily: () => this.startRun(this.dailyMode()),
      onRematch: () => this.rematch(),
      onGhostBest: () => {
        const g = this.save.data.bestGhost;
        if (g) this.startRun({ seed: g.seed, daily: null, ghost: g });
      },
      onBuy: (id) => this.buy(id),
      onEquip: (id) => {
        if (this.save.equip(id)) {
          this.applyCosmetics();
          this.refreshData();
        }
      },
      onBoard: (tab) => void this.loadBoard(tab),
      onMenu: () => this.toMenu(),
      onSettings: (patch) => this.changeSettings(patch),
      onResetRecords: () => {
        this.save.resetRecords();
        this.lastRun = null;
        this.applyCosmetics();
        this.refreshData();
      },
      onInstall: () => this.install(),
      onFullscreen: () => this.fullscreen(),
      onRotateIgnore: () => {
        this.rotateIgnored = true;
        this.ui.show(this.screenBeforeRotate);
      },
      onClick: () => {
        this.audio.unlock();
        this.audio.play('click');
      },
    });

    this.input = new InputManager(
      document.getElementById('touch')!,
      { slide: document.getElementById('btn-slide')!, dash: document.getElementById('btn-dash')! },
      {
        onPause: () => (this.state === 'paused' ? this.resume() : this.pause()),
        onUserGesture: () => this.audio.unlock(),
      },
    );

    this.audio.setSfx(settings.sfx);
    this.audio.setMusic(settings.music);
    this.ui.applySettings(settings, this.quality.tier);
    this.applyAccessibility(settings);
    this.applyCosmetics();
    this.refreshData();
    // A tabela online só existe quando o jogo corre como artefacto Claude; nunca bloqueia.
    void this.online.init();
    this.ui.setFullscreenAvailable(!!document.documentElement.requestFullscreen && document.fullscreenEnabled !== false);

    this.bindEvents();
    this.bindWindow();
    this.resize();
  }

  // ---------------------------------------------------------------- ciclo

  start(): void {
    this.toMenu();
    this.ui.hideLoading();
    this.running = true;
    this.lastNow = performance.now();
    requestAnimationFrame(this.frame);
  }

  private frame = (now: number): void => {
    if (!this.running) return;
    requestAnimationFrame(this.frame);
    const dt = Math.min(Math.max((now - this.lastNow) / 1000, 0), SIM.maxFrameTime);
    this.lastNow = now;
    this.time += dt;
    this.stateT += dt;

    this.input.pollGamepad();
    if (this.state === 'playing' || this.state === 'menu') this.quality.sample(dt);

    switch (this.state) {
      case 'menu': this.updateDemo(dt); break;
      case 'playing': this.updatePlaying(dt); break;
      case 'countdown': {
        const left = COUNTDOWN - this.stateT;
        this.ui.setCountdown(Math.max(1, Math.ceil((left / COUNTDOWN) * 3)));
        if (left <= 0) {
          this.ui.setCountdown(null);
          this.timestep.reset();
          this.input.setEnabled(true);
          this.setState('playing');
        }
        break;
      }
      case 'dying':
        if (this.stateT >= DYING_TIME) this.gameOver();
        break;
      default: break;
    }

    this.renderFrame(dt);
    this.audio.update();
    this.updateFps(dt);
  };

  private updatePlaying(dt: number): void {
    const steps = this.timestep.advance(dt);
    const sim = this.sim;
    const p = sim.player;
    for (let i = 0; i < steps; i++) {
      sim.step(this.input.takeFrame(this.frameInput));
      this.recorder.sample(sim.steps, p.x, p.y, this.ghostFlags());
      if (!sim.alive) break;
    }
    this.audio.setIntensity(sim.difficulty);
    const biome = this.renderer.biomes.update(dt, sim.distance);
    if (biome) this.ui.toast(biome.name, 1800);
    const fx = sim.effects;
    this.ui.updatePowerUps(fx.shield > 0, fx.magnet, fx.double);
  }

  private ghostFlags(): number {
    const p = this.sim.player;
    return (p.sliding ? FLAG_SLIDE : 0) | (p.grounded ? FLAG_GROUND : 0) | (p.wallRunning ? FLAG_WALL : 0);
  }

  private updateDemo(dt: number): void {
    if (!this.sim.alive) {
      this.demoDeadT += dt;
      if (this.demoDeadT > 1.4) this.resetDemo();
      return;
    }
    const steps = this.timestep.advance(dt);
    for (let i = 0; i < steps && this.sim.alive; i++) this.sim.step(this.demo.next(this.frameInput));
  }

  private renderFrame(dt: number): void {
    const p = this.sim.player;
    const frozen = this.state === 'paused' || this.state === 'countdown';
    const a = frozen ? 1 : Math.min(1, this.timestep.alpha);
    const x = p.prevX + (p.x - p.prevX) * a;
    const y = p.prevY + (p.y - p.prevY) * a;
    const pl = this.sim.world.platformAt(p.x);
    if (pl && p.alive) this.groundY = pl.top;
    const r = this.renderer;
    const visDt = frozen ? 0 : dt;

    r.player.update(visDt, p, x, y, pl ? pl.top : null, this.time);
    const fx = this.sim.effects;
    r.player.setEffects(fx.shield > 0 && p.alive, fx.magnet > 0 && p.alive, this.time);
    this.updateGhost(visDt, a);
    r.world.update(this.sim.world, this.time);
    r.cameraCtl.update(dt, x, y, this.groundY, this.sim.speed);
    if (!frozen && p.alive) this.emitContinuous(dt, x, y);
    r.updateEnvironment(frozen ? 0 : dt, this.time);
    r.render();

    if (this.state === 'playing' || this.state === 'countdown' || this.state === 'paused' || this.state === 'dying') {
      const s = this.sim.score;
      this.ui.updateHud(s.total, s.distance, s.credits, s.multiplier, 1 - p.dashCooldown / PLAYER.dashCooldown);
    }
  }

  private updateGhost(dt: number, alpha: number): void {
    const view = this.renderer.ghost;
    const g = this.ghostPlay;
    const f = g && this.state !== 'menu' ? g.at(this.sim.steps - 1 + alpha, this.ghostFrame) : null;
    if (!f) {
      view.root.visible = false;
      return;
    }
    const s = this.ghostState;
    s.alive = true;
    s.grounded = (f.flags & FLAG_GROUND) !== 0;
    s.sliding = (f.flags & FLAG_SLIDE) !== 0;
    s.wallRunning = (f.flags & FLAG_WALL) !== 0;
    s.vx = this.sim.speed;
    s.jumpsUsed = 0;
    s.dashing = false;
    view.root.visible = true;
    view.update(dt, s, f.x, f.y, null, this.time);
  }

  /** Rasto néon da mochila, faíscas do slide e rasto do dash. */
  private emitContinuous(dt: number, x: number, y: number): void {
    const p = this.sim.player;
    const parts = this.renderer.particles;
    this.emitAcc += dt;
    const interval = 1 / 60;
    while (this.emitAcc >= interval) {
      this.emitAcc -= interval;
      if (p.dashing) {
        parts.burst(x - 0.2, y + 0.9, 0, { count: 4, color: tmpColor.copy(this.trail).multiplyScalar(1.6), speed: 3, life: 0.35, size: 0.5, zSpread: 2 });
      } else if (p.sliding) {
        parts.burst(x - 0.3, y + 0.05, 0.2, { count: 2, color: tmpColor.copy(PALETTE.amber).multiplyScalar(1.8), speed: 6, life: 0.3, size: 0.18, angle: Math.PI * 0.85, spread: 0.6, gravity: 18 });
      }
      parts.burst(x - 0.4, y + (p.sliding ? 0.5 : 1.25), 0, {
        count: 1,
        color: tmpColor.copy(this.time % 0.5 < 0.25 ? this.trail : this.trail2).multiplyScalar(1.2),
        speed: 0.6,
        life: 0.45,
        size: 0.22,
        drag: 3,
      });
    }
  }

  // ---------------------------------------------------------------- estados

  private setState(s: GameState): void {
    this.state = s;
    this.stateT = 0;
  }

  private dailyMode(): RunMode {
    const key = dailyKey();
    const d = this.save.data.daily;
    return { seed: dailySeed(key), daily: key, ghost: d.key === key ? d.ghost : null };
  }

  private rematch(): void {
    const last = this.lastRun;
    if (!last) return this.startRun();
    // Fantasma: o melhor guardado para esta semente, senão o da última partida
    const best = this.save.data.bestGhost;
    const daily = last.daily ? this.save.data.daily.ghost : null;
    let ghost = last.ghost;
    for (const g of [best, daily]) if (g && g.seed === last.seed && (!ghost || g.score > ghost.score)) ghost = g;
    this.startRun({ seed: last.seed, daily: last.daily, ghost });
  }

  private resetWorld(seed = randomSeed()): void {
    this.sim.reset(seed);
    this.renderer.biomes.snap(0);
    this.timestep.reset();
    this.renderer.player.reset();
    this.renderer.particles.clear();
    this.renderer.cameraCtl.snap(this.sim.player.x, this.sim.player.y);
    this.groundY = 0;
    this.lastMult = 1;
  }

  private resetDemo(): void {
    this.resetWorld();
    this.demo.reset();
    this.demoDeadT = 0;
  }

  toMenu(): void {
    this.input.setEnabled(false);
    this.ui.setHudVisible(false);
    this.ui.setCountdown(null);
    this.refreshData();
    this.ghostPlay = null;
    this.mode = { seed: 1, daily: null, ghost: null };
    this.resetDemo();
    this.setState('menu');
    this.ui.show('menu');
    this.audio.setMusicMood(0.15);
    this.audio.setIntensity(0);
    this.checkOrientation();
  }

  startRun(mode: RunMode = { seed: randomSeed(), daily: null, ghost: null }): void {
    this.audio.unlock();
    this.mode = mode;
    this.resetWorld(mode.seed);
    this.recorder.reset(this.sim.player.x);
    this.recorder.sample(0, this.sim.player.x, this.sim.player.y, this.ghostFlags());
    this.ghostPlay = null;
    if (mode.ghost) {
      try {
        this.ghostPlay = new GhostPlayback(mode.ghost.data, this.sim.startX);
      } catch {
        this.ghostPlay = null;
      }
    }
    this.ui.setMode(mode.daily ? `Desafio diário · ${mode.daily}` : mode.ghost ? `Fantasma: ${mode.ghost.score.toLocaleString('pt-PT')} pts` : null);
    this.ui.show(null);
    this.ui.setCountdown(null);
    this.ui.setHudVisible(true);
    this.input.setEnabled(true);
    this.setState('playing');
    this.audio.startMusic();
    this.audio.setMusicMood(1);
    this.checkOrientation();
  }

  pause(): void {
    if (this.state !== 'playing' && this.state !== 'countdown') return;
    this.input.setEnabled(false);
    this.ui.setCountdown(null);
    this.setState('paused');
    this.ui.show('pause');
    this.audio.setMusicMood(0.1);
  }

  resume(): void {
    if (this.state !== 'paused') return;
    this.ui.show(null);
    this.setState('countdown');
    this.audio.setMusicMood(1);
  }

  private gameOver(): void {
    const s = this.sim.score;
    const st = this.sim.stats;
    const stats: RunStats = {
      distance: s.distance, score: s.total, credits: s.credits, jumps: st.jumps, doubleJumps: st.doubleJumps, slides: st.slides,
      dashes: st.dashes, drones: st.drones, wallRuns: st.wallRuns, powerUps: st.powerUps, crumbles: st.crumbles,
      maxCombo: s.maxCombo, daily: !!this.mode.daily,
    };
    const ghost = this.recorder.length > 1 ? this.recorder.encode() : null;
    const outcome = this.save.recordFullRun({ stats, seed: this.mode.seed, dailyKey: this.mode.daily, ghost, date: dailyKey() });
    this.lastRun = { seed: this.mode.seed, daily: this.mode.daily, ghost: ghost ? { seed: this.mode.seed, score: Math.floor(s.total), data: ghost } : null };
    void this.online.submit({ score: s.total, distance: s.distance, dailyKey: this.mode.daily });
    this.ui.setHudVisible(false);
    this.refreshData();
    this.ui.showGameOver({
      score: s.total,
      distance: s.distance,
      credits: s.credits,
      drones: s.drones,
      reason: (this.sim.player.deathReason ?? 'fall') as DeathReason,
      newBestScore: outcome.newBestScore,
      newBestDistance: outcome.newBestDistance,
      bestScore: this.save.data.bestScore,
      bestDistance: this.save.data.bestDistance,
      daily: !!this.mode.daily,
      ghost: !!this.mode.ghost,
      earned: outcome.earned,
      missions: outcome.progress.completed.map((m) => `${m.text} (+${m.reward})`),
      achievements: outcome.progress.unlocked.map((a) => `${a.name} (+${a.reward})`),
      newDailyBest: outcome.newDailyBest,
      localRank: outcome.localRank,
    });
    this.setState('gameover');
    this.audio.setMusicMood(0.15);
  }

  // ---------------------------------------------------------------- eventos de jogo

  private bindEvents(): void {
    const parts = this.renderer.particles;
    const live = () => this.state === 'playing';
    const sfx = (name: Parameters<AudioManager['play']>[0], param?: number) => {
      if (live()) this.audio.play(name, param);
    };
    const c = (col: THREE.Color, k: number) => col.clone().multiplyScalar(k);

    this.events.on('jump', (e) => {
      parts.burst(e.x, e.y + 0.05, 0, { count: 10, color: c(PALETTE.cyan, 1.3), speed: 4, life: 0.4, size: 0.22, angle: Math.PI * 0.75, spread: 1.2, gravity: 8 });
      sfx('jump');
      this.haptic(8);
    });
    this.events.on('doubleJump', (e) => {
      parts.burst(e.x, e.y + 0.6, 0, { count: 22, color: c(PALETTE.magenta, 1.6), speed: 6, life: 0.45, size: 0.25 });
      sfx('doubleJump');
      this.haptic(10);
    });
    this.events.on('land', (e) => {
      const k = Math.min(1, e.impact / 25);
      parts.burst(e.x, e.y + 0.05, 0, { count: 6 + Math.round(k * 12), color: c(WHITE, 0.8), speed: 3 + k * 5, life: 0.35, size: 0.2, angle: Math.PI / 2, spread: Math.PI, gravity: 10 });
      if (k > 0.75) this.renderer.cameraCtl.shake(0.12 * k);
      sfx('land', k * 20);
    });
    this.events.on('slide', () => sfx('slide'));
    this.events.on('dash', (e) => {
      parts.burst(e.x, e.y + 0.9, 0, { count: 26, color: c(PALETTE.cyan, 2), speed: 9, life: 0.4, size: 0.3, angle: Math.PI, spread: 1.4 });
      this.renderer.cameraCtl.shake(0.15);
      sfx('dash');
      this.haptic(15);
    });
    this.events.on('dashReady', () => {
      if (!live()) return;
      this.ui.dashReady();
      this.audio.play('dashReady');
    });
    this.events.on('credit', (e) => {
      parts.burst(e.x, e.y, 0, { count: 8, color: c(PALETTE.gold, 1.8), speed: 4, life: 0.35, size: 0.22 });
      sfx('credit', e.multiplier);
      if (live() && e.multiplier > this.lastMult) this.ui.toast(`Combo x${e.multiplier}`);
      this.lastMult = e.multiplier;
    });
    this.events.on('droneDestroyed', (e) => {
      parts.burst(e.x, e.y, 0, { count: 40, color: c(PALETTE.magenta, 2), speed: 10, life: 0.6, size: 0.35, gravity: 6 });
      parts.burst(e.x, e.y, 0, { count: 16, color: c(PALETTE.red, 2.4), speed: 5, life: 0.5, size: 0.45 });
      this.renderer.cameraCtl.shake(0.3);
      sfx('drone');
      if (live()) this.ui.toast('+25 drone');
      this.haptic(25);
    });
    this.events.on('death', (e) => {
      const y = e.y + 0.9;
      parts.burst(e.x, y, 0, { count: 70, color: c(PALETTE.cyan, 2.2), speed: 12, life: 0.9, size: 0.35, gravity: 10 });
      parts.burst(e.x, y, 0, { count: 50, color: c(PALETTE.magenta, 2.2), speed: 8, life: 1.0, size: 0.4, gravity: 6 });
      this.renderer.cameraCtl.shake(e.reason === 'fall' ? 0.2 : 0.6);
      if (live()) {
        this.audio.play('death');
        this.haptic([40, 40, 90]);
        this.input.setEnabled(false);
        this.setState('dying');
      }
    });
    this.events.on('powerUp', (e) => {
      const col = e.kind === 'magnet' ? PALETTE.red : e.kind === 'shield' ? PALETTE.cyan : PALETTE.lime;
      parts.burst(e.x, e.y, 0, { count: 30, color: c(col, 2), speed: 7, life: 0.5, size: 0.3 });
      sfx('powerUp');
      if (live()) this.ui.toast(e.kind === 'magnet' ? 'Íman!' : e.kind === 'shield' ? 'Escudo!' : 'Créditos x2!');
      this.haptic(12);
    });
    this.events.on('shieldBreak', (e) => {
      parts.burst(e.x, e.y, 0, { count: 50, color: c(PALETTE.cyan, 2.2), speed: 9, life: 0.6, size: 0.3 });
      this.renderer.cameraCtl.shake(0.3);
      sfx('shieldBreak');
      if (live()) this.ui.toast('Escudo destruído');
      this.haptic([20, 30, 20]);
    });
    this.events.on('wallRun', (e) => {
      parts.burst(e.x, e.y + 0.9, -1.2, { count: 16, color: c(PALETTE.cyan, 1.8), speed: 4, life: 0.4, size: 0.22 });
      sfx('wallRun');
      this.haptic(8);
    });
    this.events.on('crumble', (e) => {
      parts.burst(e.x, e.y, 0, { count: 14, color: c(PALETTE.amber, 1.4), speed: 3, life: 0.6, size: 0.25, angle: -Math.PI / 2, spread: 1.6, gravity: 12 });
      sfx('crumble');
    });
    this.events.on('milestone', (e) => {
      if (!live()) return;
      this.ui.toast(`${e.distance.toLocaleString('pt-PT')} m`);
      this.audio.play('milestone');
    });
  }

  private haptic(pattern: number | number[]): void {
    if (!this.save.settings.haptics || this.state !== 'playing') return;
    try {
      navigator.vibrate?.(pattern);
    } catch {
      /* não suportado (iOS) */
    }
  }

  // ---------------------------------------------------------------- definições e janela

  /** Dados guardados → menu, loja, missões. */
  private refreshData(): void {
    this.ui.setData(this.save.data, dailyKey());
  }

  private applyCosmetics(): void {
    const d = this.save.data;
    this.renderer.player.setSuit(suitColors(d));
    this.trail.set(trailColor(d));
    this.trail2.set(suitColors(d).scarf);
  }

  private applyAccessibility(s: Settings): void {
    this.renderer.cameraCtl.shakeEnabled = !s.reduceMotion;
    this.renderer.world.reduceFlashes = s.reduceMotion;
    this.renderer.setHighContrast(s.highContrast);
    this.input.leftHanded = s.leftHanded;
  }

  private buy(id: string): void {
    const item = itemById(id);
    const { result, bonus } = this.save.buy(id);
    if (result === 'ok') {
      this.audio.play('buy');
      this.applyCosmetics();
      this.ui.toast(bonus > 0 ? `${item?.name ?? ''} comprado! +${bonus} (conquista)` : `${item?.name ?? ''} comprado!`, 1800);
    } else if (result === 'funds') {
      this.ui.toast(`Faltam ${((item?.price ?? 0) - this.save.data.wallet).toLocaleString('pt-PT')} créditos`, 1800);
    }
    this.refreshData();
  }

  private async loadBoard(tab: BoardTab): Promise<void> {
    if (tab === 'local') return;
    const list = await this.online.fetch();
    if (this.ui.board !== tab) return; // o utilizador já mudou de separador
    if (!list) {
      this.ui.showBoardMessage(
        'Tabela online indisponível.',
        'A tabela partilhada funciona quando o jogo é aberto como artefacto no Claude, com sessão iniciada. Os recordes locais continuam guardados neste aparelho.',
      );
      return;
    }
    this.ui.showOnlineBoard(rankOnline(list, tab === 'daily' ? 'daily' : 'all', dailyKey()), tab === 'daily');
  }

  private changeSettings(patch: Partial<Settings>): void {
    this.save.updateSettings(patch);
    const s = this.save.settings;
    this.applyAccessibility(s);
    if (patch.quality) this.quality.setMode(patch.quality);
    if (patch.sfx !== undefined) this.audio.setSfx(s.sfx);
    if (patch.music !== undefined) this.audio.setMusic(s.music);
    if (patch.music && this.state !== 'menu') this.audio.startMusic();
    this.ui.applySettings(s, this.quality.tier);
  }

  private onQuality(p: QualityProfile): void {
    this.renderer.applyProfile(p);
    this.ui.setQualityNow(this.save.settings.quality, p.tier);
  }

  private bindWindow(): void {
    const onResize = () => this.resize();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', () => setTimeout(onResize, 150));
    window.visualViewport?.addEventListener('resize', onResize);

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.pause();
        this.audio.suspend();
      } else {
        this.audio.resume();
        this.lastNow = performance.now();
      }
    });
    window.addEventListener('pagehide', () => this.pause());

    const markTouch = (e: PointerEvent) => {
      if (e.pointerType === 'touch') document.body.classList.add('touch');
      else if (e.pointerType === 'mouse') document.body.classList.remove('touch');
      this.checkOrientation();
    };
    window.addEventListener('pointerdown', markTouch, { capture: true, passive: true });
    if (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0) document.body.classList.add('touch');

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.installPrompt = e as InstallPromptEvent;
      this.ui.setInstallAvailable(true);
    });
    window.addEventListener('appinstalled', () => this.ui.setInstallAvailable(false));

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.pause();
      this.ui.toast('A recuperar os gráficos…', 2500);
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.renderer.applyProfile(this.quality.profile);
      this.ui.toast('Gráficos recuperados');
    });
  }

  private resize(): void {
    const app = this.canvas.parentElement!;
    this.renderer.resize(app.clientWidth, app.clientHeight);
    this.checkOrientation();
  }

  private checkOrientation(): void {
    const portrait = window.innerHeight > window.innerWidth * 1.05;
    const touch = document.body.classList.contains('touch');
    const want = portrait && touch && !this.rotateIgnored && (this.state === 'menu' || this.state === 'playing' || this.state === 'countdown' || this.state === 'paused');
    if (want && this.ui.screen !== 'rotate') {
      this.pause();
      this.screenBeforeRotate = this.ui.screen;
      this.ui.show('rotate');
    } else if (!want && this.ui.screen === 'rotate') {
      this.ui.show(this.screenBeforeRotate);
    }
  }

  private async fullscreen(): Promise<void> {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
        await o.lock?.('landscape').catch(() => undefined);
      }
    } catch {
      this.ui.toast('Ecrã inteiro não disponível aqui');
    }
  }

  private async install(): Promise<void> {
    if (!this.installPrompt) return;
    await this.installPrompt.prompt().catch(() => undefined);
    this.installPrompt = null;
    this.ui.setInstallAvailable(false);
  }

  private updateFps(dt: number): void {
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc >= 0.5) {
      this.ui.setFps(this.fpsFrames / this.fpsAcc, this.quality.tier, this.renderer.particles.count);
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
  }
}
