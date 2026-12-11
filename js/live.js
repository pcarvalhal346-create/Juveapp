// Match tracker estilo "casa de apostas": campo 2D com a bola em movimento,
// zonas de ataque/perigo e estatísticas em tempo real.
//
// Fontes gratuitas não fornecem coordenadas reais da bola (isso só existe em feeds
// pagos, como os usados pelas casas de apostas). Por isso o motor abaixo gera o
// movimento da bola a partir de um modelo estatístico do jogo:
//   - modo "demo": simula um jogo completo (golos incluídos), acelerado;
//   - modo "live": acompanha um jogo real; o resultado, os golos e (quando disponíveis)
//     as estatísticas vêm da API, e a animação nunca inventa golos.

const W = 105, H = 68;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const STAT_KEYS = [
  ['attacks', 'Ataques'],
  ['danger', 'Ataques perigosos'],
  ['shots', 'Remates'],
  ['onTarget', 'Remates à baliza'],
  ['corners', 'Cantos'],
  ['fouls', 'Faltas'],
  ['offsides', 'Foras de jogo'],
  ['yellow', 'Cartões amarelos'],
  ['red', 'Cartões vermelhos'],
  ['saves', 'Defesas'],
];

function emptyStats() {
  const o = { possTime: 0 };
  STAT_KEYS.forEach(([k]) => (o[k] = 0));
  return o;
}

export class MatchSim {
  /**
   * @param {object} o
   * @param {'demo'|'live'} o.mode
   * @param {string} o.home @param {string} o.away
   * @param {'h'|'a'|null} o.juve  lado da Juventus (para ligeira vantagem no modo demo)
   * @param {number} o.speed   multiplicador do relógio (demo)
   * @param {string[]} o.homePlayers @param {string[]} o.awayPlayers
   */
  constructor(o) {
    this.mode = o.mode;
    this.home = o.home; this.away = o.away;
    this.juve = o.juve ?? null;
    this.speed = o.speed || 20;
    this.players = { h: o.homePlayers || [], a: o.awayPlayers || [] };
    this.kickoff = o.kickoff ? new Date(o.kickoff).getTime() : null;

    this.minute = 0;
    this.period = this.mode === 'demo' ? '1H' : '1H';
    this.added1 = Math.round(rnd(1, 4));
    this.added2 = Math.round(rnd(2, 6));
    this.htLeft = 0;
    this.score = { h: 0, a: 0 };
    this.stats = { h: emptyStats(), a: emptyStats() };
    this.events = [];
    this.poss = Math.random() < 0.5 ? 'h' : 'a';
    this.firstKick = this.poss;
    this.phase = 'kickoff';
    this.ball = { x: W / 2, y: H / 2 };
    this.target = { x: W / 2, y: H / 2 };
    this.ballSpeed = 3;
    this.trail = [];
    this.fx = [];          // efeitos visuais temporários (linhas de remate)
    this.banner = { text: 'Início do jogo', team: null };
    this.nextAction = 1200;
    this.nextDribble = 400;
    this.lastActionMinute = 0;
    this.paused = false;
    this.subsDone = { h: 0, a: 0 };
    this.listeners = { change: [], event: [] };
    this.realStats = null;
    if (this.mode === 'live') this.syncClock();
  }

  on(type, fn) { this.listeners[type].push(fn); }
  emit(type, p) { this.listeners[type].forEach((f) => f(p)); }

  teamName(t) { return t === 'h' ? this.home : this.away; }
  other(t) { return t === 'h' ? 'a' : 'h'; }
  /** +1 se a equipa ataca para a direita, -1 para a esquerda */
  dir(t) { return (t === 'h') === (this.period !== '2H') ? 1 : -1; }
  /** converte coordenada "no referencial do atacante" (0 = própria baliza) para o campo */
  fx2x(t, f) { return this.dir(t) > 0 ? f : W - f; }

  clockText() {
    if (this.period === 'FT') return 'Terminado';
    if (this.period === 'HT') return 'Intervalo';
    if (this.period === 'PRE') return 'Antes do jogo';
    const m = Math.floor(this.minute);
    if (this.period === '1H' && m >= 45) return `45+${m - 44}'`;
    if (this.period === '2H' && m >= 90) return `90+${m - 89}'`;
    return `${m + 1}'`;
  }

  // ---------- relógio ----------
  /** Modo live: o minuto é estimado a partir da hora de início real. */
  syncClock(status) {
    if (!this.kickoff) return;
    const el = (Date.now() - this.kickoff) / 60e3;
    status = (status || '').toUpperCase();
    if (status === 'FT' || status === 'AET' || status === 'PEN' || status.startsWith('MATCH FINISHED')) { this.setPeriod('FT'); return; }
    if (el < 0) { this.period = 'PRE'; this.minute = 0; return; }
    if (status === 'HT' || (el >= 47 && el < 63 && status !== '2H')) { this.setPeriod('HT'); this.minute = 45; return; }
    if (el < 47 && status !== '2H') { this.setPeriod('1H'); this.minute = Math.min(el, 49); return; }
    this.setPeriod('2H'); this.minute = clamp(45 + (el - 63), 45, 100);
    if (el > 115) this.setPeriod('FT');
  }

  setPeriod(p) {
    if (this.period === p) return;
    const prev = this.period;
    this.period = p;
    if (p === 'HT') { this.banner = { text: 'Intervalo', team: null }; this.ball = { x: W / 2, y: H / 2 }; this.target = { ...this.ball }; this.phase = 'kickoff'; }
    if (p === '2H' && prev !== '2H') { this.kickoffFor(this.other(this.firstKick || 'h')); this.banner = { text: 'Início da 2.ª parte', team: null }; }
    if (p === 'FT') { this.banner = { text: 'Fim do jogo', team: null }; this.ball = { x: W / 2, y: H / 2 }; this.target = { ...this.ball }; this.phase = 'kickoff'; this.emit('event', { type: 'ft' }); }
    this.emit('change');
  }

  kickoffFor(t) {
    this.poss = t; this.phase = 'kickoff';
    this.ball = { x: W / 2, y: H / 2 }; this.target = { ...this.ball };
    this.trail = [];
    this.nextAction = 900;
  }

  // ---------- ciclo principal ----------
  update(dt) {
    if (this.paused) return;
    // relógio
    if (this.mode === 'demo') {
      if (this.period === '1H' || this.period === '2H') {
        this.minute += (dt / 60000) * this.speed;
        if (this.period === '1H' && this.minute >= 45 + this.added1) { this.minute = 45; this.htLeft = 3500; this.setPeriod('HT'); }
        if (this.period === '2H' && this.minute >= 90 + this.added2) { this.setPeriod('FT'); }
      } else if (this.period === 'HT') {
        this.htLeft -= dt;
        if (this.htLeft <= 0) { this.minute = 45; this.setPeriod('2H'); }
      }
    } else if (this.period === '1H' || this.period === '2H') {
      this.minute += dt / 60000;
    }

    if (this.period === '1H' || this.period === '2H') {
      // posse
      this.stats[this.poss].possTime += dt;
      // ações
      this.nextAction -= dt;
      this.nextDribble -= dt;
      if (this.nextAction <= 0) { this.act(); this.nextAction = rnd(1300, 2400); this.nextDribble = rnd(350, 650); }
      else if (this.nextDribble <= 0 && ['safe', 'attack', 'danger'].includes(this.phase)) { this.dribble(); this.nextDribble = rnd(350, 650); }
    }

    // física da bola
    const k = 1 - Math.exp(-dt / 1000 * this.ballSpeed);
    this.ball.x += (this.target.x - this.ball.x) * k;
    this.ball.y += (this.target.y - this.ball.y) * k;
    this.trail.push({ x: this.ball.x, y: this.ball.y });
    if (this.trail.length > 28) this.trail.shift();
    this.fx = this.fx.filter((f) => (f.ttl -= dt) > 0);
  }

  zoneTarget(phase, t = this.poss) {
    const ranges = { safe: [14, 52], attack: [55, 82], danger: [85, 99], kickoff: [52.5, 52.5] };
    const [a, b] = ranges[phase];
    let f = rnd(a, b);
    let y = phase === 'danger' ? rnd(16, 52) : rnd(6, H - 6);
    return { x: this.fx2x(t, f), y };
  }

  dribble() {
    const z = this.zoneTarget(this.phase);
    this.target = { x: this.ball.x + (z.x - this.ball.x) * 0.35, y: this.ball.y + (z.y - this.ball.y) * 0.35 };
    this.ballSpeed = 2.2;
  }

  /** Probabilidade escalada pelo tempo de jogo decorrido desde a última ação. */
  scale() {
    const dm = Math.max(0.01, this.minute - this.lastActionMinute);
    this.lastActionMinute = this.minute;
    return Math.min(2.5, dm / 0.6);
  }

  strength(t) {
    if (this.mode !== 'demo' || !this.juve) return 1;
    return t === this.juve ? 1.15 : 0.9;
  }

  setPhase(p, t = this.poss) {
    if (p === 'attack' && this.phase !== 'attack' && this.phase !== 'danger') this.stats[t].attacks++;
    if (p === 'danger' && this.phase !== 'danger') { this.stats[t].danger++; if (this.phase !== 'attack') this.stats[t].attacks++; }
    this.phase = p;
    this.target = this.zoneTarget(p, t);
    this.ballSpeed = p === 'danger' ? 3.2 : 2.6;
    const label = { safe: 'Posse de bola', attack: 'Ataque', danger: 'Ataque perigoso', kickoff: 'Pontapé de saída' }[p];
    this.banner = { text: label, team: t };
  }

  changePoss(reason) {
    this.poss = this.other(this.poss);
    const z = this.ball;
    // recuperação: a fase depende de onde a bola está no referencial da nova equipa
    const f = this.dir(this.poss) > 0 ? z.x : W - z.x;
    this.phase = f > 80 ? 'danger' : f > 52 ? 'attack' : 'safe';
    this.banner = { text: reason || 'Recuperação de bola', team: this.poss };
    this.target = { x: z.x + this.dir(this.poss) * rnd(4, 10), y: clamp(z.y + rnd(-8, 8), 3, H - 3) };
    this.ballSpeed = 3;
  }

  log(type, t, extra = {}) {
    if (this.mode === 'live' && type !== 'goal') return null; // em jogos reais só registamos eventos reais
    const ev = { min: this.clockText(), type, team: t, ...extra };
    this.events.unshift(ev);
    this.emit('event', ev);
    return ev;
  }

  playerOf(t, pos) {
    const list = this.players[t];
    if (!list || !list.length) return null;
    if (pos === 'att') return pick(list.slice(-5));
    return pick(list.slice(1));
  }

  act() {
    const t = this.poss, o = this.other(t);
    const s = this.scale();
    const st = this.strength(t);

    // subs (demo)
    if (this.mode === 'demo' && this.period === '2H' && this.minute > 58) {
      for (const side of ['h', 'a']) {
        if (this.subsDone[side] < 5 && Math.random() < 0.05 * s) {
          this.subsDone[side]++;
          this.log('sub', side, { text: 'Substituição' });
        }
      }
    }

    // falta cometida pelo adversário
    if (this.phase !== 'kickoff' && Math.random() < 0.075 * s) {
      this.stats[o].fouls++;
      const r = Math.random();
      if (r < 0.025) { this.stats[o].red++; this.log('red', o, { text: 'Cartão vermelho', player: this.playerOf(o) }); }
      else if (r < 0.2) { this.stats[o].yellow++; this.log('yellow', o, { text: 'Cartão amarelo', player: this.playerOf(o) }); }
      this.banner = { text: this.phase === 'danger' ? 'Livre perigoso' : 'Livre', team: t };
      this.ballSpeed = 1.5;
      return;
    }

    switch (this.phase) {
      case 'kickoff':
        this.setPhase('safe');
        break;
      case 'safe': {
        const r = Math.random();
        if (r < 0.45 * st) this.setPhase('attack');
        else if (r < 0.45 * st + 0.2 / st) this.changePoss();
        else this.setPhase('safe');
        break;
      }
      case 'attack': {
        const r = Math.random();
        if (Math.random() < 0.03 * s) { this.stats[t].offsides++; this.changePoss('Fora de jogo'); this.banner = { text: 'Fora de jogo', team: t }; return; }
        if (r < 0.34 * st) this.setPhase('danger');
        else if (r < 0.34 * st + 0.26 / st) this.changePoss();
        else if (r < 0.75) this.setPhase('attack');
        else this.setPhase('safe');
        break;
      }
      case 'danger': {
        if (Math.random() < Math.min(0.85, 0.42 * s * st)) return this.shot(t);
        if (Math.random() < Math.min(0.6, 0.12 * s)) return this.corner(t);
        const r = Math.random();
        if (r < 0.42 / st) this.changePoss('Bola recuperada');
        else if (r < 0.75) this.setPhase('danger');
        else this.setPhase('attack');
        break;
      }
    }
  }

  goalMouth(t) {
    return { x: this.dir(t) > 0 ? W : 0, y: H / 2 + rnd(-3.2, 3.2) };
  }

  shot(t) {
    const o = this.other(t);
    this.stats[t].shots++;
    const onT = Math.random() < 0.4;
    const gm = this.goalMouth(t);
    const from = { ...this.ball };
    const player = this.playerOf(t, 'att');
    if (onT) {
      this.stats[t].onTarget++;
      const goal = this.mode === 'demo' && Math.random() < 0.3 * this.strength(t);
      if (goal) {
        this.target = gm; this.ballSpeed = 9;
        this.fx.push({ from, to: gm, team: t, ttl: 1500, goal: true });
        setTimeout(() => this.goal(t, player), 450);
        this.banner = { text: 'Remate!', team: t };
        return;
      }
      this.stats[o].saves++;
      this.target = { x: gm.x - this.dir(t) * 1.5, y: gm.y }; this.ballSpeed = 8;
      this.fx.push({ from, to: gm, team: t, ttl: 1200 });
      this.banner = { text: 'Remate à baliza — defesa!', team: t };
      this.log('shot-on', t, { text: 'Remate à baliza (defendido)', player });
      // canto ou posse do guarda-redes
      if (Math.random() < 0.35) { setTimeout(() => this.corner(t, true), 700); }
      else setTimeout(() => { this.poss = o; this.phase = 'safe'; this.target = { x: this.fx2x(o, 8), y: H / 2 + rnd(-6, 6) }; this.ballSpeed = 2; this.banner = { text: 'Bola com o guarda-redes', team: o }; }, 700);
    } else {
      const miss = { x: gm.x + this.dir(t) * 1, y: H / 2 + pick([-1, 1]) * rnd(5, 12) };
      this.target = miss; this.ballSpeed = 8;
      this.fx.push({ from, to: miss, team: t, ttl: 1200 });
      this.banner = { text: 'Remate ao lado', team: t };
      this.log('shot-off', t, { text: 'Remate ao lado', player });
      setTimeout(() => { this.poss = o; this.phase = 'safe'; this.target = { x: this.fx2x(o, 6), y: H / 2 + rnd(-8, 8) }; this.ballSpeed = 1.8; this.banner = { text: 'Pontapé de baliza', team: o }; }, 800);
    }
  }

  corner(t, fromSave = false) {
    if (this.period !== '1H' && this.period !== '2H') return;
    this.stats[t].corners++;
    const y = Math.random() < 0.5 ? 0.5 : H - 0.5;
    this.target = { x: this.dir(t) > 0 ? W - 0.5 : 0.5, y };
    this.ballSpeed = fromSave ? 5 : 3;
    this.banner = { text: 'Canto', team: t };
    this.poss = t; this.phase = 'danger';
    this.log('corner', t, { text: 'Canto' });
    this.nextAction = 2200;
    setTimeout(() => { if (this.phase === 'danger' && this.poss === t) { this.target = { x: this.fx2x(t, rnd(92, 99)), y: H / 2 + rnd(-8, 8) }; this.ballSpeed = 4; } }, 1100);
  }

  goal(t, player) {
    this.score[t]++;
    this.banner = { text: 'GOLO!', team: t };
    this.log('goal', t, { text: 'Golo', player });
    this.emit('event', { type: 'goal-fx', team: t });
    this.paused = true;
    setTimeout(() => { this.paused = false; this.kickoffFor(this.other(t)); this.emit('change'); }, 2200);
    this.emit('change');
  }

  /** Modo live: novo resultado vindo da API. Anima os golos que entretanto aconteceram. */
  setRealScore(h, a) {
    if (h == null || a == null) return;
    const dh = h - this.score.h, da = a - this.score.a;
    if (dh <= 0 && da <= 0) { this.score = { h, a }; return; }
    const t = dh > 0 ? 'h' : 'a';
    this.score = { h, a };
    const from = { ...this.ball };
    const gm = this.goalMouth(t);
    this.target = gm; this.ballSpeed = 9;
    this.fx.push({ from, to: gm, team: t, ttl: 1500, goal: true });
    const ev = { min: this.clockText(), type: 'goal', team: t, text: 'Golo' };
    this.events.unshift(ev);
    this.emit('event', ev);
    this.emit('event', { type: 'goal-fx', team: t });
    this.banner = { text: 'GOLO!', team: t };
    this.paused = true;
    setTimeout(() => { this.paused = false; this.kickoffFor(this.other(t)); }, 2200);
    this.emit('change');
  }

  possession() {
    const h = this.stats.h.possTime, a = this.stats.a.possTime;
    if (h + a === 0) return [50, 50];
    const p = Math.round((h / (h + a)) * 100);
    return [p, 100 - p];
  }
}

// ---------------------------------------------------------------- renderer
export class PitchRenderer {
  constructor(canvas, sim, colors = { h: '#ffffff', a: '#3b82f6' }) {
    this.c = canvas; this.ctx = canvas.getContext('2d'); this.sim = sim; this.colors = colors;
    this.resize();
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
  }
  destroy() { window.removeEventListener('resize', this._onResize); }
  resize() {
    const r = this.c.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.c.width = Math.max(300, r.width * dpr);
    this.c.height = this.c.width * (H / W);
    this.s = this.c.width / W;
  }
  X(x) { return x * this.s; }
  Y(y) { return y * this.s; }

  draw(t) {
    const { ctx, sim } = this;
    const s = this.s, cw = this.c.width, ch = this.c.height;
    // relva
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = i % 2 ? '#2b7535' : '#307f3b';
      ctx.fillRect((cw / 14) * i, 0, cw / 14 + 1, ch);
    }
    // zona de ataque
    if (['attack', 'danger'].includes(sim.phase) && (sim.period === '1H' || sim.period === '2H')) {
      const team = sim.poss, d = sim.dir(team);
      const col = this.colors[team];
      const danger = sim.phase === 'danger';
      const x0 = d > 0 ? (danger ? W - 22 : W / 2) : (danger ? 22 : W / 2);
      const x1 = d > 0 ? W : 0;
      const g = ctx.createLinearGradient(this.X(x0), 0, this.X(x1), 0);
      const pulse = danger ? 0.28 + 0.12 * Math.sin(t / 180) : 0.16;
      g.addColorStop(0, hexA(col, 0));
      g.addColorStop(1, hexA(col, pulse));
      ctx.fillStyle = g;
      ctx.fillRect(this.X(Math.min(x0, x1)), 0, this.X(Math.abs(x1 - x0)), ch);
      // seta de direção
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = col;
      const ax = this.X(W / 2 + d * 12), ay = this.Y(H / 2);
      ctx.beginPath();
      for (let k = 0; k < 3; k++) {
        const ox = ax + d * k * s * 4.5 + d * ((t / 40) % (s * 4.5));
        ctx.moveTo(ox, ay - s * 3); ctx.lineTo(ox + d * s * 2.5, ay); ctx.lineTo(ox, ay + s * 3);
      }
      ctx.lineWidth = s * 0.8; ctx.strokeStyle = col; ctx.stroke();
      ctx.restore();
    }
    // linhas
    ctx.strokeStyle = 'rgba(255,255,255,.75)';
    ctx.lineWidth = Math.max(1, s * 0.25);
    const m = 0;
    ctx.strokeRect(this.X(m) + ctx.lineWidth / 2, this.Y(m) + ctx.lineWidth / 2, cw - ctx.lineWidth, ch - ctx.lineWidth);
    line(ctx, this.X(W / 2), 0, this.X(W / 2), ch);
    circle(ctx, this.X(W / 2), this.Y(H / 2), 9.15 * s);
    dot(ctx, this.X(W / 2), this.Y(H / 2), s * 0.5);
    for (const side of [0, 1]) {
      const x = side ? W : 0, d = side ? -1 : 1;
      rect(ctx, this.X(side ? W - 16.5 : 0), this.Y(H / 2 - 20.15), 16.5 * s, 40.3 * s);
      rect(ctx, this.X(side ? W - 5.5 : 0), this.Y(H / 2 - 9.15), 5.5 * s, 18.3 * s);
      dot(ctx, this.X(x + d * 11), this.Y(H / 2), s * 0.45);
      ctx.beginPath();
      const a = Math.acos(5.5 / 9.15);
      if (side) ctx.arc(this.X(W - 11), this.Y(H / 2), 9.15 * s, Math.PI - a, Math.PI + a);
      else ctx.arc(this.X(11), this.Y(H / 2), 9.15 * s, -a, a);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.25)';
      ctx.fillRect(this.X(side ? W - 0.9 : 0), this.Y(H / 2 - 3.66), 0.9 * s, 7.32 * s);
    }
    // efeitos de remate
    for (const f of sim.fx) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, f.ttl / 600);
      ctx.setLineDash([s * 1.2, s * 0.8]);
      ctx.strokeStyle = f.goal ? '#d4af5a' : this.colors[f.team];
      ctx.lineWidth = s * 0.4;
      line(ctx, this.X(f.from.x), this.Y(f.from.y), this.X(f.to.x), this.Y(f.to.y));
      ctx.restore();
    }
    // rasto
    const tr = sim.trail;
    if (tr.length > 2) {
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 1; i < tr.length; i++) {
        ctx.globalAlpha = (i / tr.length) * 0.5;
        ctx.strokeStyle = this.colors[sim.poss];
        ctx.lineWidth = s * 0.7 * (i / tr.length);
        line(ctx, this.X(tr[i - 1].x), this.Y(tr[i - 1].y), this.X(tr[i].x), this.Y(tr[i].y));
      }
      ctx.restore();
    }
    // bola
    const bx = this.X(sim.ball.x), by = this.Y(sim.ball.y);
    const live = sim.period === '1H' || sim.period === '2H';
    if (live) {
      ctx.beginPath();
      ctx.fillStyle = hexA(this.colors[sim.poss], 0.25);
      ctx.arc(bx, by, s * (2.4 + 0.6 * Math.sin(t / 200)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = s * 0.8;
    ctx.fillStyle = '#fff';
    ctx.arc(bx, by, s * 1.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = s * 0.25; ctx.strokeStyle = '#111'; ctx.stroke();
  }
}

function line(ctx, a, b, c, d) { ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); }
function rect(ctx, x, y, w, h) { ctx.strokeRect(x, y, w, h); }
function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); }
function dot(ctx, x, y, r) { ctx.beginPath(); ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
function hexA(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
