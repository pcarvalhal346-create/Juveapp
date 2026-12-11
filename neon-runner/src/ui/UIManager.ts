import type { DeathReason } from '../game/types';
import type { QualitySetting, SaveData, Settings } from '../save/SaveManager';

export type Screen = 'menu' | 'pause' | 'gameover' | 'settings' | 'howto' | 'rotate' | 'confirm' | 'fatal';

export interface UIHandlers {
  onPlay(): void;
  onPause(): void;
  onResume(): void;
  onRestart(): void;
  onMenu(): void;
  onSettings(patch: Partial<Settings>): void;
  onResetRecords(): void;
  onInstall(): void;
  onFullscreen(): void;
  onRotateIgnore(): void;
  onClick(): void;
}

export interface GameOverInfo {
  score: number;
  distance: number;
  credits: number;
  drones: number;
  reason: DeathReason;
  newBestScore: boolean;
  newBestDistance: boolean;
  bestScore: number;
  bestDistance: number;
}

const REASONS: Record<DeathReason, string> = {
  fall: 'Caíste no abismo entre os prédios.',
  wall: 'Chocaste contra a parede de um prédio.',
  barrier: 'Atingiste uma barreira.',
  laser: 'Cortado por um laser. Desliza por baixo!',
  drone: 'Abatido por um drone. Desliza, salta ou usa o dash.',
};

const QUALITY_NAMES: Record<string, string> = { high: 'alta', medium: 'média', low: 'baixa' };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} em falta no HTML`);
  return el as T;
};

const fmt = (n: number) => Math.floor(n).toLocaleString('pt-PT');

/**
 * Toda a interface em DOM (acessível, nítida em qualquer resolução, sem custo para a GPU).
 * As escritas no HUD só acontecem quando o valor muda.
 */
export class UIManager {
  private screens = new Map<Screen, HTMLElement>();
  private current: Screen | null = null;
  private settingsReturn: Screen = 'menu';
  private hud = $('hud');
  private elScore = $('hud-score');
  private elDist = $('hud-dist');
  private elCredits = $('hud-credits');
  private elMult = $('hud-mult');
  private elBest = $('hud-best');
  private dashBtn = $('btn-dash');
  private dashRing = document.getElementById('dash-ring') as unknown as SVGCircleElement;
  private toastEl = $('toast');
  private countdownEl = $('countdown');
  private fpsEl = $('fps');
  private jumpHint = $('jump-hint');
  private last = { score: -1, dist: -1, credits: -1, mult: -1, dash: -1 };
  private toastTimer = 0;
  private hintShownRuns = 0;

  constructor(private readonly h: UIHandlers) {
    for (const s of ['menu', 'pause', 'gameover', 'settings', 'howto', 'rotate', 'confirm', 'fatal'] as Screen[]) this.screens.set(s, $(s));

    const click = (id: string, fn: () => void) =>
      $(id).addEventListener('click', (e) => {
        e.preventDefault();
        this.h.onClick();
        fn();
      });
    click('btn-play', () => this.h.onPlay());
    click('btn-howto', () => this.show('howto'));
    click('btn-howto-back', () => this.show('menu'));
    click('btn-settings', () => this.openSettings('menu'));
    click('btn-pause-settings', () => this.openSettings('pause'));
    click('btn-settings-back', () => this.show(this.settingsReturn));
    click('btn-fullscreen', () => this.h.onFullscreen());
    click('btn-install', () => this.h.onInstall());
    click('btn-pause', () => this.h.onPause());
    click('btn-resume', () => this.h.onResume());
    click('btn-restart', () => this.h.onRestart());
    click('btn-pause-menu', () => this.h.onMenu());
    click('btn-retry', () => this.h.onRestart());
    click('btn-go-menu', () => this.h.onMenu());
    click('btn-reset', () => this.show('confirm'));
    click('btn-confirm-no', () => this.show('settings'));
    click('btn-confirm-yes', () => {
      this.h.onResetRecords();
      this.show('settings');
      this.toast('Recordes apagados');
    });
    click('btn-rotate-ignore', () => this.h.onRotateIgnore());
    click('btn-reload', () => location.reload());

    $('set-quality').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b?.dataset.v) return;
      this.h.onClick();
      this.h.onSettings({ quality: b.dataset.v as QualitySetting });
    });
    const toggle = (id: string, key: keyof Settings) =>
      $<HTMLInputElement>(id).addEventListener('change', (e) => {
        this.h.onClick();
        this.h.onSettings({ [key]: (e.target as HTMLInputElement).checked } as Partial<Settings>);
      });
    toggle('set-sfx', 'sfx');
    toggle('set-music', 'music');
    toggle('set-haptics', 'haptics');
    toggle('set-fps', 'showFps');
  }

  get screen(): Screen | null {
    return this.current;
  }

  show(screen: Screen | null): void {
    for (const [name, el] of this.screens) el.hidden = name !== screen;
    this.current = screen;
    if (screen) {
      const first = this.screens.get(screen)!.querySelector<HTMLElement>('.btn-primary, .btn');
      // Foco para teclado / comando, sem roubar foco em toque
      if (first && !document.body.classList.contains('touch')) first.focus({ preventScroll: true });
    }
  }

  private openSettings(from: Screen): void {
    this.settingsReturn = from;
    this.show('settings');
  }

  hideLoading(): void {
    $('loading').classList.add('done');
    setTimeout(() => $('loading').remove(), 500);
  }

  fatal(message: string): void {
    $('fatal-msg').textContent = message;
    this.hideLoading();
    this.show('fatal');
  }

  setInstallAvailable(on: boolean): void {
    $('btn-install').hidden = !on;
  }

  setFullscreenAvailable(on: boolean): void {
    $('btn-fullscreen').hidden = !on;
  }

  applySettings(s: Settings, tierNow: string): void {
    for (const b of $('set-quality').querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-checked', String(b.dataset.v === s.quality));
    $<HTMLInputElement>('set-sfx').checked = s.sfx;
    $<HTMLInputElement>('set-music').checked = s.music;
    $<HTMLInputElement>('set-haptics').checked = s.haptics;
    $<HTMLInputElement>('set-fps').checked = s.showFps;
    this.fpsEl.hidden = !s.showFps;
    this.setQualityNow(s.quality, tierNow);
  }

  setQualityNow(mode: QualitySetting, tier: string): void {
    $('quality-now').textContent = mode === 'auto' ? `Automática: neste momento em qualidade ${QUALITY_NAMES[tier]}.` : `Qualidade ${QUALITY_NAMES[tier]} fixa.`;
  }

  setRecords(d: SaveData): void {
    $('menu-best').textContent = fmt(d.bestScore);
    $('menu-dist').textContent = `${fmt(d.bestDistance)} m`;
    $('menu-credits').textContent = fmt(d.totalCredits);
    this.elBest.textContent = d.bestScore > 0 ? `Recorde ${fmt(d.bestScore)}` : '';
  }

  setHudVisible(on: boolean): void {
    this.hud.hidden = !on;
    document.body.classList.toggle('playing', on);
    if (on) {
      this.last = { score: -1, dist: -1, credits: -1, mult: -1, dash: -1 };
      this.hintShownRuns++;
      this.jumpHint.classList.remove('fade');
      // Dica visível só nas primeiras partidas e durante uns segundos
      if (this.hintShownRuns > 2) this.jumpHint.classList.add('fade');
      else setTimeout(() => this.jumpHint.classList.add('fade'), 6000);
    }
  }

  updateHud(score: number, dist: number, credits: number, mult: number, dashFrac: number): void {
    const l = this.last;
    const s = Math.floor(score), d = Math.floor(dist);
    if (s !== l.score) { this.elScore.textContent = fmt(s); l.score = s; }
    if (d !== l.dist) { this.elDist.textContent = fmt(d); l.dist = d; }
    if (credits !== l.credits) { this.elCredits.textContent = fmt(credits); l.credits = credits; }
    if (mult !== l.mult) {
      this.elMult.textContent = `combo x${mult}`;
      this.elMult.classList.toggle('hot', mult > 1);
      l.mult = mult;
    }
    const q = Math.round(dashFrac * 50) / 50;
    if (q !== l.dash) {
      // dashFrac: 1 = pronto, 0 = acabou de ser usado
      this.dashRing.style.strokeDashoffset = String(100 - q * 100);
      this.dashBtn.classList.toggle('cooling', q < 1);
      l.dash = q;
    }
  }

  dashReady(): void {
    this.dashBtn.classList.remove('ready-flash');
    void this.dashBtn.offsetWidth;
    this.dashBtn.classList.add('ready-flash');
  }

  showGameOver(info: GameOverInfo): void {
    $('go-reason').textContent = REASONS[info.reason];
    $('go-score').textContent = fmt(info.score);
    $('go-dist').textContent = `${fmt(info.distance)} m`;
    $('go-credits').textContent = fmt(info.credits);
    $('go-drones').textContent = fmt(info.drones);
    $('go-record').hidden = !info.newBestScore;
    $('go-best').textContent = info.newBestScore
      ? `Recorde anterior batido! Melhor distância: ${fmt(info.bestDistance)} m`
      : `Recorde: ${fmt(info.bestScore)} pontos · ${fmt(info.bestDistance)} m`;
    this.show('gameover');
  }

  toast(text: string, ms = 1400): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  setCountdown(n: number | null): void {
    this.countdownEl.hidden = n === null;
    if (n !== null) this.countdownEl.textContent = String(n);
  }

  setFps(fps: number, tier: string, particles: number): void {
    if (!this.fpsEl.hidden) this.fpsEl.textContent = `${fps.toFixed(0)} fps · ${tier} · ${particles} p`;
  }
}
