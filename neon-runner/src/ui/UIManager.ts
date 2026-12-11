import type { DeathReason } from '../game/types';
import type { LocalEntry, OnlineEntry } from '../meta/Leaderboard';
import { ACHIEVEMENTS, missionText } from '../meta/Progression';
import { SHOP_ITEMS, type ItemKind } from '../meta/Shop';
import type { QualitySetting, SaveData, Settings } from '../save/SaveManager';

export type Screen = 'menu' | 'pause' | 'gameover' | 'settings' | 'howto' | 'rotate' | 'confirm' | 'fatal' | 'shop' | 'missions' | 'records';
export type BoardTab = 'local' | 'all' | 'daily';

export interface UIHandlers {
  onPlay(): void;
  onPause(): void;
  onResume(): void;
  onRestart(): void;
  onDaily(): void;
  onRematch(): void;
  onGhostBest(): void;
  onBuy(id: string): void;
  onEquip(id: string): void;
  onBoard(tab: BoardTab): void;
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
  daily: boolean;
  ghost: boolean;
  earned: number;
  missions: string[];
  achievements: string[];
  newDailyBest: boolean;
  localRank: number;
}

const REASONS: Record<DeathReason, string> = {
  fall: 'Caíste no abismo entre os prédios.',
  wall: 'Chocaste contra a parede de um prédio.',
  barrier: 'Atingiste uma barreira.',
  laser: 'Cortado por um laser. Desliza por baixo!',
  drone: 'Abatido por um drone. Desliza, salta ou usa o dash.',
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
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
  private shopTab: ItemKind = 'suit';
  private boardTab: BoardTab = 'local';
  private data: SaveData | null = null;
  private pw = { shield: $('pw-shield'), magnet: $('pw-magnet'), double: $('pw-double') };
  private lastPw = { shield: false, magnet: -1, double: -1 };
  /** Screen a que o "Voltar" da loja/missões/recordes regressa. */
  private metaReturn: Screen = 'menu';

  constructor(private readonly h: UIHandlers) {
    for (const s of ['menu', 'pause', 'gameover', 'settings', 'howto', 'rotate', 'confirm', 'fatal', 'shop', 'missions', 'records'] as Screen[]) this.screens.set(s, $(s));

    const click = (id: string, fn: () => void) =>
      $(id).addEventListener('click', (e) => {
        e.preventDefault();
        this.h.onClick();
        fn();
      });
    click('btn-play', () => this.h.onPlay());
    click('btn-daily', () => this.h.onDaily());
    click('btn-rematch', () => this.h.onRematch());
    click('btn-ghost-best', () => this.h.onGhostBest());
    click('btn-shop', () => this.openMeta('shop'));
    click('btn-missions', () => this.openMeta('missions'));
    click('btn-records', () => this.openMeta('records'));
    click('btn-shop-back', () => this.show(this.metaReturn));
    click('btn-missions-back', () => this.show(this.metaReturn));
    click('btn-records-back', () => this.show(this.metaReturn));
    $('shop-tabs').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b?.dataset.v) return;
      this.h.onClick();
      this.shopTab = b.dataset.v as ItemKind;
      this.renderShop();
    });
    $('shop-grid').addEventListener('click', (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('.item');
      const id = card?.dataset.id;
      if (!id || !this.data) return;
      this.h.onClick();
      if (this.data.owned.includes(id)) this.h.onEquip(id);
      else this.h.onBuy(id);
    });
    $('records-tabs').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b?.dataset.v) return;
      this.h.onClick();
      this.setBoardTab(b.dataset.v as BoardTab);
    });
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
    toggle('set-motion', 'reduceMotion');
    toggle('set-contrast', 'highContrast');
    toggle('set-lefty', 'leftHanded');
  }

  private openMeta(s: 'shop' | 'missions' | 'records'): void {
    this.metaReturn = this.current === 'gameover' ? 'gameover' : 'menu';
    if (s === 'shop') this.renderShop();
    if (s === 'missions') this.renderMissions();
    if (s === 'records') this.setBoardTab(this.boardTab);
    this.show(s);
  }

  /** Atualiza tudo o que depende dos dados guardados (menu, loja, missões). */
  setData(d: SaveData, dailyKey: string): void {
    this.data = d;
    this.setRecords(d);
    const sub = $('daily-sub');
    sub.textContent = d.daily.key === dailyKey && d.daily.attempts > 0
      ? `Hoje: melhor ${fmt(d.daily.best)} pts em ${d.daily.attempts} tentativa${d.daily.attempts === 1 ? '' : 's'}`
      : 'O mesmo percurso para todos, hoje';
    const done = d.missions.active.filter((m) => m.progress > 0 && !m.done).length;
    const badge = $('missions-badge');
    badge.hidden = done === 0;
    badge.textContent = String(done);
    $('btn-ghost-best').hidden = !d.bestGhost;
    if (this.current === 'shop') this.renderShop();
    if (this.current === 'missions') this.renderMissions();
  }

  private renderShop(): void {
    const d = this.data;
    if (!d) return;
    $('shop-wallet').textContent = fmt(d.wallet);
    for (const b of $('shop-tabs').querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-selected', String(b.dataset.v === this.shopTab));
    for (const b of $('shop-tabs').querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-checked', String(b.dataset.v === this.shopTab));
    const grid = $('shop-grid');
    grid.replaceChildren();
    for (const it of SHOP_ITEMS) {
      if (it.kind !== this.shopTab) continue;
      const owned = d.owned.includes(it.id);
      const equipped = d.equipped[it.kind] === it.id;
      const card = el('button', `item${equipped ? ' equipped' : ''}`);
      card.dataset.id = it.id;
      const sw = el('div', `sw${it.trail ? ' trail' : ''}`);
      const cols = it.suit ? [it.suit.body, it.suit.accent, it.suit.visor, it.suit.scarf] : [it.trail!];
      for (const c of cols) {
        const i = el('i');
        i.style.background = c;
        i.style.color = c;
        sw.append(i);
      }
      card.append(sw, el('b', '', it.name));
      if (equipped) card.append(el('small', '', 'Equipado'));
      else if (owned) card.append(el('small', '', 'Equipar'));
      else card.append(el('small', d.wallet >= it.price ? 'price' : 'price poor', `${fmt(it.price)} créditos`));
      card.setAttribute('aria-label', `${it.name}${equipped ? ', equipado' : owned ? ', equipar' : `, comprar por ${it.price} créditos`}`);
      grid.append(card);
    }
  }

  private renderMissions(): void {
    const d = this.data;
    if (!d) return;
    $('missions-level').textContent = `Nível ${d.missions.level + 1}`;
    const list = $('mission-list');
    list.replaceChildren();
    for (const m of d.missions.active) {
      const li = el('li', 'mission');
      li.append(el('span', '', missionText(m)), el('small', '', `+${m.reward}`));
      const bar = el('div', 'bar');
      const fill = el('i');
      fill.style.width = `${Math.min(100, (m.progress / m.target) * 100)}%`;
      bar.append(fill);
      li.append(bar, el('span', 'muted', `${fmt(m.progress)} / ${fmt(m.target)}`));
      list.append(li);
    }
    $('ach-count').textContent = `${d.achievements.length} / ${ACHIEVEMENTS.length}`;
    const grid = $('ach-grid');
    grid.replaceChildren();
    for (const a of ACHIEVEMENTS) {
      const done = d.achievements.includes(a.id);
      const card = el('div', `ach${done ? ' done' : ''}`);
      card.append(el('b', '', `${done ? '★ ' : ''}${a.name}`), el('span', '', `${a.desc} · +${a.reward}`));
      grid.append(card);
    }
  }

  private setBoardTab(tab: BoardTab): void {
    this.boardTab = tab;
    for (const b of $('records-tabs').querySelectorAll<HTMLButtonElement>('button')) {
      b.setAttribute('aria-selected', String(b.dataset.v === tab));
      b.setAttribute('aria-checked', String(b.dataset.v === tab));
    }
    if (tab === 'local') this.showLocalBoard(this.data?.local ?? []);
    else this.showBoardMessage('A carregar…');
    this.h.onBoard(tab);
  }

  get board(): BoardTab {
    return this.boardTab;
  }

  showLocalBoard(list: LocalEntry[]): void {
    const ol = $('board');
    ol.replaceChildren();
    if (!list.length) ol.append(el('li', 'empty', 'Ainda sem partidas. Vai correr!'));
    for (const e of list) {
      const li = el('li');
      li.append(el('span', '', `${e.date || '—'}${e.daily ? ' · diário' : ''} · ${fmt(e.distance)} m`), el('b', '', fmt(e.score)));
      ol.append(li);
    }
    $('board-note').textContent = 'As 10 melhores partidas guardadas neste aparelho.';
  }

  showOnlineBoard(list: OnlineEntry[], daily: boolean): void {
    const ol = $('board');
    ol.replaceChildren();
    if (!list.length) ol.append(el('li', 'empty', daily ? 'Ninguém jogou o desafio de hoje. Sê o primeiro!' : 'Ainda não há pontuações online.'));
    for (const e of list) {
      const li = el('li', e.me ? 'me' : '');
      li.append(el('span', '', `${e.name}${e.me ? ' (tu)' : ''}${daily ? '' : ` · ${fmt(e.distance)} m`}`), el('b', '', fmt(daily ? e.dailyBest : e.best)));
      ol.append(li);
    }
    $('board-note').textContent = daily ? 'Melhor pontuação de cada pessoa no desafio de hoje.' : 'Melhor pontuação de cada pessoa que abriu este jogo.';
  }

  showBoardMessage(text: string, note = ''): void {
    const ol = $('board');
    ol.replaceChildren(el('li', 'empty', text));
    $('board-note').textContent = note;
  }

  /** Temporizadores dos power-ups no HUD (só escreve quando muda). */
  updatePowerUps(shield: boolean, magnet: number, double: number): void {
    const l = this.lastPw;
    if (shield !== l.shield) { this.pw.shield.hidden = !shield; l.shield = shield; }
    const m = Math.ceil(magnet), x = Math.ceil(double);
    if (m !== l.magnet) { this.pw.magnet.hidden = m <= 0; this.pw.magnet.querySelector('b')!.textContent = `${m}s`; l.magnet = m; }
    if (x !== l.double) { this.pw.double.hidden = x <= 0; this.pw.double.querySelector('b')!.textContent = `${x}s`; l.double = x; }
  }

  setMode(text: string | null): void {
    const m = $('hud-mode');
    m.hidden = !text;
    m.textContent = text ?? '';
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
    $<HTMLInputElement>('set-motion').checked = s.reduceMotion;
    $<HTMLInputElement>('set-contrast').checked = s.highContrast;
    $<HTMLInputElement>('set-lefty').checked = s.leftHanded;
    document.body.classList.toggle('lefty', s.leftHanded);
    document.body.classList.toggle('contrast', s.highContrast);
    document.body.classList.toggle('calm', s.reduceMotion);
    this.fpsEl.hidden = !s.showFps;
    this.setQualityNow(s.quality, tierNow);
  }

  setQualityNow(mode: QualitySetting, tier: string): void {
    $('quality-now').textContent = mode === 'auto' ? `Automática: neste momento em qualidade ${QUALITY_NAMES[tier]}.` : `Qualidade ${QUALITY_NAMES[tier]} fixa.`;
  }

  setRecords(d: SaveData): void {
    $('menu-best').textContent = fmt(d.bestScore);
    $('menu-dist').textContent = `${fmt(d.bestDistance)} m`;
    $('menu-credits').textContent = fmt(d.wallet);
    this.elBest.textContent = d.bestScore > 0 ? `Recorde ${fmt(d.bestScore)}` : '';
  }

  setHudVisible(on: boolean): void {
    this.hud.hidden = !on;
    document.body.classList.toggle('playing', on);
    if (on) {
      this.last = { score: -1, dist: -1, credits: -1, mult: -1, dash: -1 };
      this.lastPw = { shield: true, magnet: 1, double: 1 };
      this.updatePowerUps(false, 0, 0);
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
    $('go-record').textContent = info.newBestScore ? 'Novo recorde!' : '';
    const mode = $('go-mode');
    mode.hidden = !info.daily && !info.ghost;
    mode.textContent = info.daily ? (info.newDailyBest ? 'Desafio diário · melhor de hoje!' : 'Desafio diário') : info.ghost ? 'Contra o fantasma' : '';
    $('go-best').textContent = info.newBestScore
      ? `Recorde anterior batido! Melhor distância: ${fmt(info.bestDistance)} m`
      : `Recorde: ${fmt(info.bestScore)} pontos · ${fmt(info.bestDistance)} m${info.localRank >= 0 ? ` · ${info.localRank + 1}.º neste aparelho` : ''}`;
    $('go-earned').textContent = `+${fmt(info.earned)} créditos para a carteira`;
    const list = $('go-missions');
    list.replaceChildren();
    for (const m of info.missions) list.append(el('li', '', `Missão: ${m}`));
    for (const a of info.achievements) list.append(el('li', '', `Conquista: ${a}`));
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
