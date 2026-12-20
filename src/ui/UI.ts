import type { Game } from '../game/Game';
import { spreadFor } from '../game/Weapons';
import { BLOCKS } from '../world/blocks';
import type { World } from '../world/World';
import type { Settings } from '../core/Save';

export type Screen = 'loading' | 'menu' | 'pause' | 'gameover' | 'settings' | 'help' | 'none';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/**
 * Toda a interface em DOM: ecrãs, HUD (vida, munição, pontuação, vaga, minimapa, mira dinâmica,
 * marcador de acerto, indicadores de dano, kill feed, pop-ups) e o formulário das definições.
 * Escreve no DOM só quando os valores mudam.
 */
export class UI {
  readonly hud = $('hud');
  readonly touch = $('touch');
  private readonly crosshair = $('crosshair');
  private readonly hitmarker = $('hitmarker');
  private readonly vignette = $('vignette');
  private readonly scope = $('scope');
  private readonly dirs = $('damage-dirs');
  private readonly killfeed = $('killfeed');
  private readonly popups = $('popups');
  private readonly banner = $('banner');
  private readonly prompt = $('prompt');
  private readonly mini = $<HTMLCanvasElement>('minimap');
  private readonly miniCtx = this.mini.getContext('2d')!;
  private mapImg: HTMLCanvasElement | null = null;
  private screen: Screen = 'loading';
  private settingsReturn: Screen = 'menu';
  private hitT = 0;
  private bannerT = 0;
  private cache = new Map<string, string>();
  private dmgDirs: { el: HTMLElement; t: number; x: number; z: number }[] = [];
  onSettings: (s: Settings) => void = () => undefined;

  show(s: Screen): void {
    if (s === 'settings') this.settingsReturn = this.screen === 'pause' ? 'pause' : 'menu';
    this.screen = s;
    for (const id of ['loading', 'menu', 'pause', 'gameover', 'settings', 'help']) $(id).classList.toggle('show', id === s);
  }

  get current(): Screen { return this.screen; }
  get settingsBack(): Screen { return this.settingsReturn; }

  setLoading(f: number, text?: string): void {
    $('load-fill').style.width = `${Math.round(f * 100)}%`;
    if (text) $('load-text').textContent = text;
  }

  setHud(on: boolean, touch: boolean): void {
    this.hud.classList.toggle('hidden', !on);
    this.touch.classList.toggle('hidden', !on || !touch);
  }

  setBest(best: number, wave: number): void {
    $('best-score').textContent = best.toLocaleString('pt-PT');
    $('best-wave').textContent = String(wave);
  }

  /** Liga o formulário das definições. */
  bindSettings(s: Settings): void {
    const range = (id: string, key: 'sens' | 'touchSens' | 'fov' | 'volume', fmt: (v: number) => string) => {
      const el = $<HTMLInputElement>(`s-${id}`);
      const out = $(`o-${id}`);
      el.value = String(s[key]);
      out.textContent = fmt(s[key]);
      el.addEventListener('input', () => {
        s[key] = Number(el.value);
        out.textContent = fmt(s[key]);
        this.onSettings(s);
      });
    };
    range('sens', 'sens', (v) => v.toFixed(2));
    range('tsens', 'touchSens', (v) => v.toFixed(2));
    range('fov', 'fov', (v) => `${v}°`);
    range('vol', 'volume', (v) => `${Math.round(v * 100)}%`);
    const q = $<HTMLSelectElement>('s-quality');
    q.value = s.quality;
    q.addEventListener('change', () => { s.quality = q.value as Settings['quality']; this.onSettings(s); });
    const check = (id: string, key: 'invertY' | 'showFps' | 'haptics' | 'aimAssist' | 'dynRes') => {
      const el = $<HTMLInputElement>(id);
      el.checked = s[key];
      el.addEventListener('change', () => { s[key] = el.checked; this.onSettings(s); });
    };
    check('s-invert', 'invertY');
    check('s-fps', 'showFps');
    check('s-haptics', 'haptics');
    check('s-assist', 'aimAssist');
    check('s-dynres', 'dynRes');
  }

  private set(id: string, v: string, prop: 'text' | 'html' = 'text'): void {
    if (this.cache.get(id) === v) return;
    this.cache.set(id, v);
    if (prop === 'text') $(id).textContent = v;
    else $(id).innerHTML = v;
  }

  resetHud(): void {
    this.cache.clear();
    this.killfeed.innerHTML = '';
    this.popups.innerHTML = '';
    this.dirs.innerHTML = '';
    this.dmgDirs = [];
    this.banner.classList.remove('show');
    this.hitmarker.style.opacity = '0';
    this.vignette.style.opacity = '0';
    this.prompt.textContent = '';
  }

  /** Mapa visto de cima, pré-desenhado uma vez (e redesenhado quando há destruição). */
  buildMap(w: World): void {
    const c = this.mapImg ?? document.createElement('canvas');
    c.width = w.sx;
    c.height = w.sz;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(w.sx, w.sz);
    for (let z = 0; z < w.sz; z++) {
      for (let x = 0; x < w.sx; x++) {
        const y = w.topY(x, z);
        const id = y >= 0 ? w.get(x, y, z) : 0;
        const col = BLOCKS[id]?.color ?? 0;
        const k = 0.55 + Math.min(1, Math.max(0, (y - 3) / 14)) * 0.6;
        const i = (x + z * w.sx) * 4;
        img.data[i] = Math.min(255, ((col >> 16) & 255) * k);
        img.data[i + 1] = Math.min(255, ((col >> 8) & 255) * k);
        img.data[i + 2] = Math.min(255, (col & 255) * k);
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    this.mapImg = c;
  }

  // ---------------------------------------------------------------- eventos do HUD

  hit(head: boolean, kill: boolean): void {
    this.hitmarker.classList.toggle('head', head);
    this.hitmarker.classList.toggle('kill', kill);
    this.hitT = kill ? 0.35 : 0.2;
  }

  kill(head: boolean, weapon: string, points: number, explosive: boolean): void {
    const d = document.createElement('div');
    if (head) d.className = 'hs';
    d.textContent = `${explosive ? '💥 GRANADA' : weapon}${head ? ' · CABEÇA' : ''}  +${points}`;
    this.killfeed.prepend(d);
    while (this.killfeed.children.length > 5) this.killfeed.lastElementChild!.remove();
    setTimeout(() => d.remove(), 3100);
    this.popup(`+${points}`, head ? 'TIRO NA CABEÇA' : explosive ? 'EXPLOSÃO' : 'ABATE');
  }

  popup(text: string, sub = ''): void {
    const p = document.createElement('div');
    p.className = 'popup';
    p.innerHTML = `${text}${sub ? `<small>${sub}</small>` : ''}`;
    this.popups.append(p);
    setTimeout(() => p.remove(), 1150);
  }

  showBanner(title: string, sub: string, time = 2.6): void {
    $('banner-title').textContent = title;
    $('banner-sub').textContent = sub;
    this.banner.classList.add('show');
    this.bannerT = time;
  }

  damageFrom(x: number, z: number): void {
    const el = document.createElement('div');
    el.className = 'dmg-dir';
    this.dirs.append(el);
    this.dmgDirs.push({ el, t: 1.3, x, z });
    if (this.dmgDirs.length > 6) this.dmgDirs.shift()!.el.remove();
  }

  // ---------------------------------------------------------------- por frame

  update(dt: number, g: Game, fps: number, s: Settings): void {
    const p = g.player;
    const ws = g.weapon;
    const def = ws.def;

    this.set('score', g.stats.score.toLocaleString('pt-PT'));
    this.set('wave-num', String(Math.max(1, g.stats.wave)));
    const alive = g.bots.filter((b) => b.alive).length + g.toSpawn;
    this.set('enemies-left', g.phase === 'fight' ? `${alive} INIMIGO${alive === 1 ? '' : 'S'}` : g.stats.wave > 0 ? 'A REAGRUPAR…' : 'PREPARA-TE');
    this.set('weapon-name', def.name);
    this.set('ammo-mag', String(ws.ammo));
    this.set('ammo-res', `/ ${ws.reserve}`);
    $('ammo-mag').classList.toggle('low', ws.ammo <= Math.ceil(def.mag * 0.25));
    this.set('nades', '<i></i>'.repeat(p.grenades), 'html');
    const hp = Math.max(0, p.health);
    if (this.cache.get('hp') !== hp.toFixed(0)) {
      this.cache.set('hp', hp.toFixed(0));
      const f = $('health-fill');
      f.style.width = `${hp}%`;
      f.classList.toggle('low', hp < 35);
    }
    this.vignette.style.opacity = String(Math.min(1, Math.max(0, (70 - hp) / 60)) * (0.75 + Math.sin(g.stats.time * 6) * 0.1 * (hp < 35 ? 1 : 0)));
    this.set('fps', s.showFps ? `${fps.toFixed(0)} FPS` : '');

    // Mensagens
    let msg = '', warn = false;
    const scopedNow = def.kind === 'sniper' && p.ads > 0.9;
    if (ws.reloading > 0) msg = 'A RECARREGAR…';
    else if (scopedNow && !document.body.classList.contains('touch')) msg = p.holding ? 'A SUSTER A RESPIRAÇÃO' : p.breath < 0.5 ? 'SEM FÔLEGO' : 'SHIFT · SUSTER A RESPIRAÇÃO';
    else if (ws.ammo === 0 && ws.reserve === 0) { msg = 'SEM MUNIÇÃO — TROCA DE ARMA'; warn = true; }
    else if (ws.ammo <= Math.ceil(def.mag * 0.25)) { msg = 'RECARREGA'; warn = ws.ammo === 0; }
    if (this.cache.get('prompt') !== msg + warn) {
      this.cache.set('prompt', msg + warn);
      this.prompt.textContent = msg;
      this.prompt.classList.toggle('warn', warn);
    }

    // Mira: abre com a dispersão; desaparece em mira (exceto a pistola) e a correr
    const scoped = def.kind === 'sniper' && p.ads > 0.9;
    this.scope.classList.toggle('on', scoped);
    const spreadPx = (Math.tan(this.lastSpread(g)) / Math.tan((s.fov * Math.PI) / 360)) * (window.innerHeight / 2);
    this.crosshair.style.setProperty('--g', `${Math.max(4, Math.min(60, spreadPx + 4)).toFixed(1)}px`);
    this.crosshair.style.opacity = scoped ? '0' : String(p.sprinting ? 0.15 : 1 - p.ads * 0.9);
    // Vermelha quando aponta para um inimigo
    const e = g.eyePos();
    const cp = Math.cos(p.pitch);
    const tr = g.traceShot(e, -Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp, def.range);
    this.crosshair.classList.toggle('enemy', !!tr.bot);

    this.hitT = Math.max(0, this.hitT - dt);
    this.hitmarker.style.opacity = String(Math.min(1, this.hitT * 6));
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) this.banner.classList.remove('show');
    }

    // Indicadores de direção do dano
    for (let i = this.dmgDirs.length - 1; i >= 0; i--) {
      const d = this.dmgDirs[i];
      d.t -= dt;
      if (d.t <= 0) { d.el.remove(); this.dmgDirs.splice(i, 1); continue; }
      // Mesma rotação do minimapa: frente = para cima, ângulo no sentido dos ponteiros
      const vx = d.x - p.body.x, vz = d.z - p.body.z;
      const c = Math.cos(p.yaw), sn = Math.sin(p.yaw);
      const rel = Math.atan2(vx * c - vz * sn, -(vx * sn + vz * c));
      d.el.style.transform = `rotate(${rel}rad)`;
      d.el.style.opacity = String(Math.min(1, d.t * 1.5));
    }

    this.drawMinimap(g);
  }

  private lastSpread(g: Game): number {
    const p = g.player;
    return spreadFor(g.weapon.def, p.ads, p.moving, !p.body.onGround, p.crouched);
  }

  private drawMinimap(g: Game): void {
    const c = this.miniCtx;
    const W = this.mini.width;
    const p = g.player;
    const scale = 2.2; // px por bloco
    c.save();
    c.clearRect(0, 0, W, W);
    c.beginPath();
    c.arc(W / 2, W / 2, W / 2 - 1, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = '#2a2217';
    c.fillRect(0, 0, W, W);
    c.translate(W / 2, W / 2);
    c.rotate(p.yaw);
    c.scale(scale, scale);
    c.translate(-p.body.x, -p.body.z);
    if (this.mapImg) {
      c.imageSmoothingEnabled = false;
      c.globalAlpha = 0.9;
      c.drawImage(this.mapImg, 0, 0);
      c.globalAlpha = 1;
    }
    // Inimigos que dispararam há pouco (ou muito perto), à moda dos FPS militares
    for (const b of g.bots) {
      if (!b.alive) continue;
      const d = Math.hypot(b.body.x - p.body.x, b.body.z - p.body.z);
      if (b.shotT > 1.6 && d > 10) continue;
      c.fillStyle = '#ff3b2a';
      c.beginPath();
      c.arc(b.body.x, b.body.z, 1.5, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = '#e0b43a';
    for (const k of g.pickups) if (k.alive) c.fillRect(k.x - 0.8, k.z - 0.8, 1.6, 1.6);
    c.restore();
    // Jogador (seta fixa ao centro, a apontar para cima)
    c.fillStyle = '#fff';
    c.beginPath();
    c.moveTo(W / 2, W / 2 - 7);
    c.lineTo(W / 2 + 5, W / 2 + 5);
    c.lineTo(W / 2, W / 2 + 2);
    c.lineTo(W / 2 - 5, W / 2 + 5);
    c.closePath();
    c.fill();
  }

  gameOver(g: Game, record: boolean): void {
    const st = g.stats;
    $('go-sub').textContent = `Caíste na vaga ${Math.max(1, st.wave)}`;
    $('go-score').textContent = st.score.toLocaleString('pt-PT');
    $('go-wave').textContent = String(Math.max(1, st.wave));
    $('go-kills').textContent = String(st.kills);
    $('go-heads').textContent = String(st.headshots);
    $('go-acc').textContent = `${st.shots ? Math.round((st.hits / st.shots) * 100) : 0}%`;
    const t = Math.floor(st.time);
    $('go-time').textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    $('new-record').classList.toggle('hidden', !record);
  }
}
