import * as api from './api.js';
import { MatchSim, PitchRenderer, STAT_KEYS } from './live.js';
import { CLUB, TROPHIES, HISTORY, LEGENDS, SQUAD_FALLBACK, QUIZ, NEWS_FEEDS } from './data.js';

const view = document.getElementById('view');
const $ = (s, el = document) => el.querySelector(s);
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get: (k, d) => { try { const v = localStorage.getItem('u:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('u:' + k, JSON.stringify(v)); } catch { /* */ } },
};

let cleanup = null;           // função para limpar timers da página atual
let forceRefresh = false;

// ---------------------------------------------------------------- utilitários
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2600);
}
const fmtDate = (d, o) => new Date(d).toLocaleDateString('pt-PT', o);
const fmtTime = (d) => new Date(d).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
function ago(d) {
  if (!d) return '';
  const m = Math.round((Date.now() - new Date(d)) / 60000);
  if (m < 1) return 'agora';
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `há ${h} h`;
  return fmtDate(d, { day: 'numeric', month: 'short' });
}
const isJuveName = (n = '') => /juventus/i.test(n);
const initials = (n = '') => n.replace(/[^\p{L} ]/gu, '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function badge(name, url, cls = '') {
  if (isJuveName(name)) return `<span class="badge juve ${cls}" aria-hidden="true"></span>`;
  if (url) return `<img class="badge ${cls}" src="${esc(url)}/tiny" alt="" loading="lazy" onerror="this.onerror=null;this.src='${esc(url)}'">`;
  return `<span class="badge ${cls}">${esc(initials(name))}</span>`;
}
function result(m) {
  if (m.hs == null) return null;
  const juveHome = m.homeId === api.TEAM_ID || isJuveName(m.home);
  const j = juveHome ? m.hs : m.as, o = juveHome ? m.as : m.hs;
  return j > o ? 'V' : j === o ? 'E' : 'D';
}
const skeleton = (n = 3) => Array.from({ length: n }, () => '<div class="skeleton"></div>').join('<div style="height:10px"></div>');
function staleNote(res) {
  return res && res.stale ? `<div class="notice">Sem ligação — a mostrar dados guardados ${ago(res.at)}.</div>` : '';
}
const disclaimer = `<footer class="disclaimer">App de adeptos, <b>não oficial</b>. Sem qualquer ligação à Juventus FC.<br>Dados: TheSportsDB · Notícias: Google News e respetivas fontes.</footer>`;

// ---------------------------------------------------------------- router
const routes = {
  '': home, 'noticias': news, 'jogos': fixtures, 'ao-vivo': live, 'classificacao': table,
  'plantel': squad, 'mais': more, 'clube': club, 'quiz': quiz, 'previsoes': predictions, 'sobre': about,
};

async function router() {
  if (cleanup) { try { cleanup(); } catch { /* */ } cleanup = null; }
  const [path, arg] = location.hash.replace(/^#\/?/, '').split('/');
  const fn = routes[path] || home;
  document.querySelectorAll('.tabbar a').forEach((a) => {
    const tab = a.dataset.tab;
    const active = tab === (path || 'home') || (tab === 'mais' && ['classificacao', 'plantel', 'clube', 'quiz', 'previsoes', 'sobre'].includes(path));
    a.classList.toggle('active', active);
  });
  window.scrollTo(0, 0);
  view.innerHTML = '';
  try { await fn(arg); } catch (e) { console.error(e); view.innerHTML = `<div class="empty">Ocorreu um erro ao carregar esta página.<br><button class="btn" onclick="location.reload()">Tentar de novo</button></div>`; }
  forceRefresh = false;
}
window.addEventListener('hashchange', router);
document.getElementById('refreshBtn').addEventListener('click', () => { forceRefresh = true; toast('A atualizar…'); router(); });

// ---------------------------------------------------------------- INÍCIO
async function home() {
  view.innerHTML = `
    <section id="hero">${skeleton(1)}</section>
    <div class="quick">
      <a href="#/classificacao"><b>≡</b>Tabela</a>
      <a href="#/plantel"><b>☺</b>Plantel</a>
      <a href="#/previsoes"><b>?</b>Prever</a>
      <a href="#/quiz"><b>★</b>Quiz</a>
    </div>
    <div class="section-title"><h2>Últimas notícias</h2><a href="#/noticias">Ver todas</a></div>
    <section id="homeNews" class="news">${skeleton(3)}</section>
    <div class="section-title"><h2>Últimos resultados</h2><a href="#/jogos">Calendário</a></div>
    <section id="homeResults">${skeleton(2)}</section>
    ${disclaimer}`;

  const fixturesP = api.getFixtures(forceRefresh).catch(() => null);
  const newsP = api.getNews(store.get('lang', 'pt'), forceRefresh).catch(() => null);

  const fx = await fixturesP;
  const hero = $('#hero');
  if (!fx) {
    hero.innerHTML = `<div class="hero"><div class="empty">Não foi possível carregar os jogos.<br><br><a class="btn primary" href="#/ao-vivo/demo">Ver jogo de demonstração</a></div></div>`;
  } else {
    const now = Date.now();
    const liveM = fx.data.find((m) => api.isLive(m, now));
    const next = liveM || fx.data.find((m) => new Date(m.date).getTime() > now - 115 * 60e3 && !api.isFinished(m, now));
    hero.innerHTML = next ? heroCard(next, !!liveM) : `<div class="hero"><div class="empty">Sem jogos agendados de momento.</div></div>`;
    if (next && !liveM) startCountdown(next);
    const past = fx.data.filter((m) => api.isFinished(m, now)).slice(-3).reverse();
    $('#homeResults').innerHTML = past.length ? past.map(fixtureRow).join('') : '<div class="empty">Sem resultados recentes.</div>';
    hero.insertAdjacentHTML('beforeend', staleNote(fx));
  }

  const n = await newsP;
  const hn = $('#homeNews');
  if (!hn) return;
  hn.innerHTML = n && n.data.length ? n.data.slice(0, 5).map((it, i) => newsItem(it, i === 0)).join('') : `<div class="empty">Notícias indisponíveis neste momento.</div>`;
}

function heroCard(m, isLiveNow) {
  return `
  <a class="hero" href="#/ao-vivo/${m.id}" style="display:block">
    <div class="meta"><span>${esc(m.comp || '')}${m.round ? ' · J' + esc(m.round) : ''}</span>
      ${isLiveNow ? '<span class="chip live">Ao vivo</span>' : '<span class="chip gold">Próximo jogo</span>'}</div>
    <div class="versus">
      <div class="team">${badge(m.home, m.homeBadge)}${esc(m.home)}</div>
      ${isLiveNow && m.hs != null ? `<div class="score">${m.hs} - ${m.as}</div>` : '<div class="vs">VS</div>'}
      <div class="team">${badge(m.away, m.awayBadge)}${esc(m.away)}</div>
    </div>
    <div class="muted small" style="text-align:center">${fmtDate(m.date, { weekday: 'long', day: 'numeric', month: 'long' })} · ${fmtTime(m.date)}${m.venue ? ' · ' + esc(m.venue) : ''}</div>
    ${isLiveNow ? '<div style="text-align:center;margin-top:12px"><span class="btn primary">Acompanhar ao vivo ▸</span></div>' : '<div class="countdown" id="countdown"></div>'}
  </a>`;
}

function startCountdown(m) {
  const el = $('#countdown');
  const tick = () => {
    if (!el.isConnected) return;
    let s = Math.max(0, Math.floor((new Date(m.date) - Date.now()) / 1000));
    const d = Math.floor(s / 86400); s -= d * 86400;
    const h = Math.floor(s / 3600); s -= h * 3600;
    const mi = Math.floor(s / 60); s -= mi * 60;
    el.innerHTML = [[d, 'dias'], [h, 'horas'], [mi, 'min'], [s, 'seg']].map(([v, l]) => `<div><b>${String(v).padStart(2, '0')}</b><span>${l}</span></div>`).join('');
  };
  tick();
  const id = setInterval(tick, 1000);
  cleanup = () => clearInterval(id);
}

function newsItem(it, big = false) {
  const thumb = it.img ? `<img class="thumb" src="${esc(it.img)}" alt="" loading="lazy">` : `<div class="thumb">${esc((it.source || 'NEWS').slice(0, 18))}</div>`;
  return `<a class="news-item ${big ? 'big' : ''}" href="${esc(it.link)}" target="_blank" rel="noopener">
    ${thumb}<div><h3>${esc(it.title)}</h3><div class="src">${esc(it.source || '')}${it.date ? ' · ' + ago(it.date) : ''}</div></div></a>`;
}

// ---------------------------------------------------------------- NOTÍCIAS
async function news() {
  const lang = store.get('lang', 'pt');
  view.innerHTML = `<h1 class="page">Notícias</h1>
    <div class="seg" id="langs">${Object.entries(NEWS_FEEDS).map(([k, f]) => `<button data-l="${k}" class="${k === lang ? 'on' : ''}">${f.label}</button>`).join('')}</div>
    <div id="newsList" class="news" style="margin-top:12px">${skeleton(5)}</div>${disclaimer}`;
  $('#langs').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    store.set('lang', b.dataset.l); news();
  });
  try {
    const r = await api.getNews(lang, forceRefresh);
    $('#newsList').innerHTML = r.data.map((it, i) => newsItem(it, i === 0)).join('') + staleNote(r);
  } catch {
    $('#newsList').innerHTML = `<div class="empty">Não foi possível carregar as notícias.<br>Verifica a ligação e toca em ⟳.</div>`;
  }
}

// ---------------------------------------------------------------- JOGOS / CALENDÁRIO
function fixtureRow(m) {
  const d = new Date(m.date);
  const now = Date.now();
  const lv = api.isLive(m, now), done = api.isFinished(m, now);
  const r = result(m);
  let right = `<div class="res muted" style="font-size:13px">${fmtTime(d)}</div>`;
  if (lv) right = `<div class="res"><span class="chip live">Live</span><div>${m.hs ?? 0}<br>${m.as ?? 0}</div></div>`;
  else if (done && m.hs != null) right = `<div class="res">${m.hs}<br>${m.as}</div><span class="res-tag ${r}">${r}</span>`;
  return `<a class="fixture" href="#/ao-vivo/${m.id}" style="${done && m.hs != null ? 'grid-template-columns:56px 1fr auto auto' : ''}">
    <div class="date"><b>${d.getDate()}</b><span>${fmtDate(d, { weekday: 'short' })}</span></div>
    <div class="teams">
      <div>${badge(m.home, m.homeBadge, 'sm')}${esc(m.home)}</div>
      <div>${badge(m.away, m.awayBadge, 'sm')}${esc(m.away)}</div>
      <div class="comp">${esc(m.comp || '')}${m.round ? ' · Jornada ' + esc(m.round) : ''}</div>
    </div>${right}</a>`;
}

async function fixtures() {
  view.innerHTML = `<h1 class="page">Jogos</h1>
    <div class="seg" id="fxTabs"><button data-t="next" class="on">Próximos</button><button data-t="past">Resultados</button></div>
    <div id="fxList" style="margin-top:6px">${skeleton(4)}</div>
    <a class="btn block" href="#/classificacao" style="margin-top:16px">Ver classificação da Serie A</a>${disclaimer}`;
  let res;
  try { res = await api.getFixtures(forceRefresh); } catch {
    $('#fxList').innerHTML = `<div class="empty">Não foi possível carregar o calendário.<br>Verifica a ligação e toca em ⟳.</div>`; return;
  }
  const render = (tab) => {
    const now = Date.now();
    let list = res.data.filter((m) => (tab === 'next' ? !api.isFinished(m, now) : api.isFinished(m, now)));
    if (tab === 'past') list = list.reverse();
    if (!list.length) { $('#fxList').innerHTML = `<div class="empty">${tab === 'next' ? 'Sem jogos agendados conhecidos.' : 'Sem resultados.'}</div>`; return; }
    let html = '', month = '';
    for (const m of list) {
      const mo = fmtDate(m.date, { month: 'long', year: 'numeric' });
      if (mo !== month) { html += `<div class="month">${mo}</div>`; month = mo; }
      html += fixtureRow(m);
    }
    if (tab === 'past') {
      const form = list.slice(0, 5).map((m) => `<span class="res-tag ${result(m)}">${result(m)}</span>`).join('');
      html = `<div class="card" style="display:flex;justify-content:space-between;align-items:center;margin-top:10px"><span class="muted small">Forma recente</span><div class="form">${form}</div></div>` + html;
    }
    $('#fxList').innerHTML = html + staleNote(res);
  };
  render('next');
  $('#fxTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $('#fxTabs').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    render(b.dataset.t);
  });
}

// ---------------------------------------------------------------- CLASSIFICAÇÃO
async function table() {
  view.innerHTML = `<h1 class="page">Serie A — Classificação</h1><div id="tbl" class="card" style="padding:6px">${skeleton(6)}</div>
    <div class="small muted" style="margin:10px 4px;display:flex;gap:14px;flex-wrap:wrap">
      <span><i style="display:inline-block;width:8px;height:8px;background:#3b82f6;border-radius:2px"></i> Liga dos Campeões</span>
      <span><i style="display:inline-block;width:8px;height:8px;background:#f59e0b;border-radius:2px"></i> Liga Europa / Conference</span>
      <span><i style="display:inline-block;width:8px;height:8px;background:#ef4444;border-radius:2px"></i> Despromoção</span></div>${disclaimer}`;
  try {
    const r = await api.getTable(forceRefresh);
    const n = r.data.length;
    $('#tbl').innerHTML = `<table class="standings"><thead><tr><th>#</th><th style="text-align:left">Equipa</th><th>J</th><th>V</th><th>E</th><th>D</th><th>DG</th><th>Pts</th></tr></thead><tbody>
      ${r.data.map((t) => {
        const z = t.pos <= 4 ? 'zone-cl' : t.pos <= 6 ? 'zone-el' : t.pos > n - 3 ? 'zone-rel' : '';
        return `<tr class="${t.id === api.TEAM_ID ? 'me' : ''}"><td class="pos ${z}">${t.pos}</td><td class="tn">${badge(t.team, t.badge, 'sm')}${esc(t.team)}</td><td>${t.p}</td><td>${t.w}</td><td>${t.d}</td><td>${t.l}</td><td>${t.gd > 0 ? '+' : ''}${t.gd}</td><td><b>${t.pts}</b></td></tr>`;
      }).join('')}</tbody></table>` + staleNote(r);
  } catch {
    $('#tbl').innerHTML = `<div class="empty">Classificação indisponível neste momento.</div>`;
  }
}

// ---------------------------------------------------------------- PLANTEL
async function squad() {
  view.innerHTML = `<h1 class="page">Plantel</h1><div id="sq">${skeleton(4)}</div>${disclaimer}`;
  let list, note = '';
  try { const r = await api.getSquad(forceRefresh); list = r.data; note = staleNote(r); }
  catch { list = SQUAD_FALLBACK; note = `<div class="notice">Lista de referência guardada na app — pode não refletir o plantel atual.</div>`; }
  const groups = ['Guarda-redes', 'Defesa', 'Médio', 'Avançado'];
  $('#sq').innerHTML = groups.map((g) => {
    const ps = list.filter((p) => p.pos === g);
    if (!ps.length) return '';
    return `<div class="month">${g === 'Guarda-redes' ? g : g + 's'}</div><div class="squad">${ps.map((p) => `
      <div class="player"><div class="ph">${p.num ? `<span class="num">${esc(p.num)}</span>` : ''}${p.img ? `<img src="${esc(p.img)}" alt="" loading="lazy">` : `<span class="ini">${esc(initials(p.name))}</span>`}</div>
      <div class="info"><b>${esc(p.name)}</b><span>${esc(p.nat || g)}</span></div></div>`).join('')}</div>`;
  }).join('') + note;
}

// ---------------------------------------------------------------- MAIS
function more() {
  const items = [
    ['classificacao', '≡', 'Classificação', 'Tabela da Serie A'],
    ['plantel', '☺', 'Plantel', 'Jogadores da equipa principal'],
    ['ao-vivo/demo', '▶', 'Jogo de demonstração', 'Experimenta o campo ao vivo'],
    ['previsoes', '?', 'Previsões', 'Aposta no resultado (só por diversão, sem dinheiro)'],
    ['quiz', '★', 'Quiz bianconero', 'Quanto sabes sobre a Vecchia Signora?'],
    ['clube', '♜', 'O Clube', 'História, títulos e lendas'],
    ['sobre', 'i', 'Sobre a app', 'Fontes de dados e privacidade'],
  ];
  view.innerHTML = `<h1 class="page">Mais</h1><div class="menu">${items.map(([h, i, t, s]) => `<a href="#/${h}"><span class="mi">${i}</span><div><b>${t}</b><span>${s}</span></div></a>`).join('')}</div>
    <div class="card" style="margin-top:16px" id="installCard" hidden><b>Instalar a app</b><p class="muted small">Adiciona a app ao ecrã principal para a abrires como uma app normal.</p><button class="btn primary block" id="installBtn">Instalar</button></div>
    <div class="notice">iPhone: no Safari toca em <b>Partilhar</b> → <b>Adicionar ao ecrã principal</b>. Android: menu ⋮ → <b>Instalar app</b>.</div>${disclaimer}`;
  if (deferredInstall) {
    $('#installCard').hidden = false;
    $('#installBtn').onclick = async () => { deferredInstall.prompt(); deferredInstall = null; $('#installCard').hidden = true; };
  }
}

function club() {
  view.innerHTML = `<h1 class="page">O Clube</h1>
    <div class="hero"><div style="font-size:22px;font-weight:800">${CLUB.fullName}</div>
      <div class="muted small" style="margin-top:6px">Fundado a ${CLUB.founded} · ${CLUB.city}</div>
      <div class="muted small">Estádio: ${CLUB.stadium} (${CLUB.capacity} lugares) · Cores: ${CLUB.colors}</div>
      <div style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap">${CLUB.nicknames.map((n) => `<span class="chip gold">${esc(n)}</span>`).join('')}</div></div>
    <div class="section-title"><h2>Palmarés</h2></div>
    <div class="trophies">${TROPHIES.map((t) => `<div class="trophy"><b>${t.n}</b><span>${t.t}</span></div>`).join('')}</div>
    <div class="section-title"><h2>História</h2></div>
    <div class="timeline">${HISTORY.map(([y, t]) => `<div><b>${y}</b>${esc(t)}</div>`).join('')}</div>
    <div class="section-title"><h2>Lendas</h2></div>
    <div style="display:flex;gap:6px;flex-wrap:wrap">${LEGENDS.map((l) => `<span class="chip">${esc(l)}</span>`).join('')}</div>${disclaimer}`;
}

function quiz() {
  const qs = [...QUIZ].sort(() => Math.random() - 0.5);
  let i = 0, score = 0;
  const best = store.get('quizBest', 0);
  const render = () => {
    if (i >= qs.length) {
      const nb = Math.max(best, score); store.set('quizBest', nb);
      view.innerHTML = `<h1 class="page">Quiz</h1><div class="card" style="text-align:center"><div style="font-size:54px;font-weight:900;color:var(--gold)">${score}/${qs.length}</div>
        <p>${score >= 9 ? 'Fino alla fine! És um verdadeiro bianconero. ⚪⚫' : score >= 6 ? 'Muito bem! Mais um pouco e chegas ao topo.' : 'Continua a aprender sobre a Vecchia Signora!'}</p>
        <p class="muted small">Melhor pontuação: ${nb}</p><button class="btn primary" id="again">Jogar de novo</button></div>`;
      $('#again').onclick = quiz; return;
    }
    const q = qs[i];
    view.innerHTML = `<h1 class="page">Quiz</h1><div class="muted small">Pergunta ${i + 1} de ${qs.length} · Pontos: ${score}</div>
      <div class="progress"><i style="width:${(i / qs.length) * 100}%"></i></div>
      <div class="card"><b style="font-size:17px">${esc(q.q)}</b><div id="opts">${q.a.map((a, k) => `<button class="quiz-opt" data-k="${k}">${esc(a)}</button>`).join('')}</div></div>`;
    $('#opts').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || $('#opts').dataset.done) return;
      $('#opts').dataset.done = 1;
      const k = +b.dataset.k;
      if (k === q.c) { score++; b.classList.add('right'); } else { b.classList.add('wrong'); $(`#opts [data-k="${q.c}"]`).classList.add('right'); }
      setTimeout(() => { i++; render(); }, 1100);
    });
  };
  render();
}

async function predictions() {
  view.innerHTML = `<h1 class="page">Previsões</h1><p class="muted small">Prevê o resultado dos próximos jogos. Só por diversão — sem dinheiro, sem registo. Fica guardado neste telemóvel.</p><div id="pr">${skeleton(2)}</div>`;
  let res;
  try { res = await api.getFixtures(); } catch { $('#pr').innerHTML = '<div class="empty">Jogos indisponíveis.</div>'; return; }
  const preds = store.get('preds', {});
  const now = Date.now();
  const upcoming = res.data.filter((m) => new Date(m.date) > now).slice(0, 5);
  const past = res.data.filter((m) => preds[m.id] && api.isFinished(m, now));
  let pts = 0;
  past.forEach((m) => {
    const p = preds[m.id];
    if (p.h === m.hs && p.a === m.as) pts += 3;
    else if (Math.sign(p.h - p.a) === Math.sign(m.hs - m.as)) pts += 1;
  });
  $('#pr').innerHTML = `<div class="card" style="display:flex;justify-content:space-between"><span>Os teus pontos</span><b style="color:var(--gold)">${pts} pts</b></div>
    <p class="muted small">Resultado exato = 3 pts · Vencedor certo = 1 pt</p>` +
    (upcoming.length ? upcoming.map((m) => {
      const p = preds[m.id] || { h: 0, a: 0 };
      return `<div class="card" style="margin-top:10px" data-id="${m.id}">
        <div class="muted small" style="text-align:center">${esc(m.comp || '')} · ${fmtDate(m.date, { day: 'numeric', month: 'short' })} ${fmtTime(m.date)}</div>
        <div class="versus" style="margin:10px 0 0">
          <div class="team">${badge(m.home, m.homeBadge)}${esc(m.home)}<div class="stepper"><button data-s="h-">−</button><b data-v="h">${p.h}</b><button data-s="h+">+</button></div></div>
          <div class="vs">VS</div>
          <div class="team">${badge(m.away, m.awayBadge)}${esc(m.away)}<div class="stepper"><button data-s="a-">−</button><b data-v="a">${p.a}</b><button data-s="a+">+</button></div></div>
        </div></div>`;
    }).join('') : '<div class="empty">Sem jogos futuros conhecidos.</div>') +
    (past.length ? `<div class="section-title"><h2>Histórico</h2></div>` + past.slice(-8).reverse().map((m) => `<div class="card small" style="margin-top:8px;display:flex;justify-content:space-between"><span>${esc(m.home)} ${m.hs}-${m.as} ${esc(m.away)}</span><span class="muted">tu: ${preds[m.id].h}-${preds[m.id].a}</span></div>`).join('') : '');
  $('#pr').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-s]'); if (!b) return;
    const card = b.closest('[data-id]'), id = card.dataset.id;
    const all = store.get('preds', {});
    const p = all[id] || { h: 0, a: 0 };
    const [side, op] = [b.dataset.s[0], b.dataset.s[1]];
    p[side] = Math.max(0, Math.min(15, p[side] + (op === '+' ? 1 : -1)));
    all[id] = p; store.set('preds', all);
    card.querySelector(`[data-v="${side}"]`).textContent = p[side];
  });
}

function about() {
  view.innerHTML = `<h1 class="page">Sobre</h1><div class="card stack small" style="line-height:1.6">
    <p><b>Bianconeri — Fan App</b> é uma app gratuita feita por e para adeptos. Não é oficial e não tem qualquer ligação à Juventus FC.</p>
    <p><b>Sem conta, sem compras, sem publicidade.</b> Não há login nem registo. As tuas previsões e pontuações ficam guardadas apenas neste dispositivo.</p>
    <p><b>Fontes:</b> jogos, resultados, classificação e plantel via TheSportsDB (API pública). Notícias via Google News — cada notícia abre no site original.</p>
    <p><b>Campo ao vivo:</b> o resultado e o tempo de jogo vêm da API. As coordenadas exatas da bola só existem em feeds pagos, por isso a animação no campo é uma representação gerada a partir do ritmo do jogo. Quando a API fornece estatísticas reais, são essas que aparecem; caso contrário, os valores são assinalados como estimativa.</p>
    <p>Funciona offline com os últimos dados guardados.</p></div>${disclaimer}`;
}

// ---------------------------------------------------------------- AO VIVO
async function live(arg) {
  // sem argumento: procura jogo ao vivo ou o próximo
  if (!arg) {
    view.innerHTML = `<h1 class="page">Ao Vivo</h1><div id="lv">${skeleton(2)}</div>`;
    let res = null;
    try { res = await api.getFixtures(forceRefresh); } catch { /* */ }
    const now = Date.now();
    const lm = res && res.data.find((m) => api.isLive(m, now));
    if (lm) { location.replace('#/ao-vivo/' + lm.id); return; }
    const next = res && res.data.find((m) => new Date(m.date) > now);
    $('#lv').innerHTML = `<div class="card" style="text-align:center">
        <div class="chip">Nenhum jogo a decorrer</div>
        ${next ? `<p>Próximo jogo: <b>${esc(next.home)} vs ${esc(next.away)}</b><br><span class="muted small">${fmtDate(next.date, { weekday: 'long', day: 'numeric', month: 'long' })} · ${fmtTime(next.date)}</span></p>
        <p class="muted small">Quando o jogo começar, abre este separador para ver a bola a mexer no campo e as estatísticas em tempo real.</p>` : '<p class="muted">Sem jogos agendados conhecidos.</p>'}
        <a class="btn primary block" href="#/ao-vivo/demo">▶ Ver jogo de demonstração</a></div>`;
    return;
  }

  let match = null, mode = 'demo';
  let res = null;
  try { res = await api.getFixtures(); } catch { /* */ }
  if (arg !== 'demo') {
    match = res && res.data.find((m) => m.id === arg);
    if (!match) { try { match = await api.getEvent(arg); } catch { /* */ } }
    if (!match) { view.innerHTML = '<div class="empty">Jogo não encontrado.<br><br><a class="btn" href="#/ao-vivo/demo">Ver demonstração</a></div>'; return; }
    const now = Date.now();
    if (api.isFinished(match, now)) return matchReport(match);
    if (!api.isLive(match, now)) return matchPreview(match);
    mode = 'live';
  } else {
    // demo: usa o próximo adversário real se existir
    const next = res && res.data.find((m) => new Date(m.date) > Date.now());
    const opp = next ? (isJuveName(next.home) ? next.away : next.home) : 'Adversário';
    const oppBadge = next ? (isJuveName(next.home) ? next.awayBadge : next.homeBadge) : null;
    match = { id: 'demo', home: 'Juventus', away: opp, homeBadge: null, awayBadge: oppBadge, comp: 'Jogo de demonstração', date: new Date().toISOString() };
  }

  let squadList = SQUAD_FALLBACK;
  try { squadList = (await api.getSquad()).data; } catch { /* */ }
  const xi = buildXI(squadList);
  const juveSide = isJuveName(match.home) ? 'h' : isJuveName(match.away) ? 'a' : null;

  const sim = new MatchSim({
    mode, home: match.home, away: match.away, juve: juveSide, speed: 20, kickoff: match.date,
    homePlayers: mode === 'demo' && juveSide === 'h' ? xi.map((p) => p.name) : [],
    awayPlayers: [],
  });
  if (mode === 'live') { sim.score = { h: match.hs ?? 0, a: match.as ?? 0 }; sim.syncClock(match.status); }

  const colors = { h: juveSide === 'a' ? '#3b82f6' : '#ffffff', a: juveSide === 'a' ? '#ffffff' : '#3b82f6' };
  document.documentElement.style.setProperty('--juve', colors.h);
  document.documentElement.style.setProperty('--opp', colors.a);

  view.innerHTML = `
    <div class="mc-head">
      <div class="meta" style="display:flex;justify-content:space-between;font-size:12px" ><span class="muted">${esc(match.comp || '')}</span>
        ${mode === 'live' ? '<span class="chip live">Ao vivo</span>' : '<span class="chip gold">Demonstração</span>'}</div>
      <div class="versus">
        <div class="team">${badge(match.home, match.homeBadge)}${esc(match.home)}</div>
        <div><div class="score" id="mcScore">0 - 0</div><div class="mc-clock" id="mcClock"></div></div>
        <div class="team">${badge(match.away, match.awayBadge)}${esc(match.away)}</div>
      </div>
      <div class="scorers" id="mcScorers"><div></div><div></div></div>
    </div>
    <div class="pitch-wrap">
      <canvas id="pitch"></canvas>
      <div class="pitch-banner" id="banner"></div>
      <div class="pitch-flash" id="flash">GOLO!</div>
    </div>
    <div class="mc-controls">
      ${mode === 'demo' ? `<div class="seg" id="speed"><button data-v="1">1×</button><button data-v="10">10×</button><button data-v="20" class="on">20×</button><button data-v="45">45×</button></div>
        <button class="btn" id="restart">↺ Reiniciar</button>`
      : `<span class="muted small" id="lvUpd">A sincronizar…</span>`}
    </div>
    <div class="seg mc-tabs" id="mcTabs"><button data-t="stats" class="on">Estatísticas</button><button data-t="events">Eventos</button><button data-t="lineups">Equipas</button></div>
    <div class="card" style="margin-top:10px" id="mcBody"></div>
    <p class="muted small" style="margin:10px 4px">${mode === 'live'
      ? 'Resultado e tempo de jogo reais. A posição da bola é uma representação animada (as coordenadas reais só existem em feeds pagos).'
      : 'Jogo simulado para demonstrar o campo ao vivo. Durante um jogo real da Juventus, o resultado e os golos vêm em tempo real da API.'}</p>
    ${disclaimer}`;

  const canvas = $('#pitch');
  const renderer = new PitchRenderer(canvas, sim, colors);
  let tab = 'stats';
  let realTimeline = null, realLineup = null;

  const bannerEl = $('#banner');
  const updateHead = () => {
    $('#mcScore').textContent = `${sim.score.h} - ${sim.score.a}`;
    const clk = $('#mcClock'); clk.textContent = sim.clockText(); clk.classList.toggle('ft', sim.period === 'FT' || sim.period === 'HT');
    const b = sim.banner;
    bannerEl.innerHTML = b.team ? `<span class="dot" style="background:${colors[b.team]}"></span>${esc(b.text)} · ${esc(sim.teamName(b.team))}` : esc(b.text);
    const goals = sim.events.filter((e) => e.type === 'goal').reverse();
    const sc = $('#mcScorers').children;
    sc[0].innerHTML = goals.filter((g) => g.team === 'h').map((g) => `⚽ ${esc(g.player || '')} ${g.min}`).join('<br>');
    sc[1].innerHTML = goals.filter((g) => g.team === 'a').map((g) => `${esc(g.player || '')} ${g.min} ⚽`).join('<br>');
  };

  const statsHtml = () => {
    const [ph, pa] = sim.possession();
    const rs = sim.realStats;
    let rows;
    let note = '';
    if (rs && rs.length) {
      rows = rs.map((r) => ({ l: r.strStat, h: +r.intHome || 0, a: +r.intAway || 0 }));
      const pos = rows.find((r) => /possession/i.test(r.l));
      note = '<div class="chip gold" style="margin-bottom:10px">Estatísticas oficiais</div>';
      return note + (pos ? possBar(pos.h, pos.a) : '') + rows.filter((r) => r !== pos).map((r) => statRow(r.l, r.h, r.a)).join('');
    }
    if (mode === 'live') note = '<div class="chip" style="margin-bottom:10px">Estimativa (estatísticas oficiais indisponíveis)</div>';
    rows = STAT_KEYS.map(([k, l]) => ({ l, h: sim.stats.h[k], a: sim.stats.a[k] }));
    return note + possBar(ph, pa) + rows.map((r) => statRow(r.l, r.h, r.a)).join('');
  };

  const eventsHtml = () => {
    const ico = { goal: '⚽', 'shot-on': '◎', 'shot-off': '○', corner: '⚑', yellow: '<span class="card-y"></span>', red: '<span class="card-r"></span>', sub: '⇄' };
    let evs = sim.events;
    if (mode === 'live' && realTimeline && realTimeline.length) {
      evs = realTimeline.map((e) => ({
        min: (e.intTime || '') + "'", team: e.idTeam === match.homeId ? 'h' : 'a',
        type: /goal/i.test(e.strTimeline) ? 'goal' : /yellow/i.test(e.strTimelineDetail || e.strTimeline) ? 'yellow' : /red/i.test(e.strTimelineDetail || e.strTimeline) ? 'red' : /subst/i.test(e.strTimeline) ? 'sub' : 'other',
        text: e.strTimelineDetail || e.strTimeline, player: e.strPlayer,
      })).reverse();
    }
    if (!evs.length) return `<div class="empty">${mode === 'live' ? 'Ainda sem eventos registados.' : 'Ainda sem eventos.'}</div>`;
    return `<ul class="events">${evs.map((e) => `<li class="${e.team === 'a' ? 'away' : ''} ${e.type === 'goal' ? 'goal' : ''}">
      <span class="min">${esc(e.min)}</span><span class="ev-ico">${ico[e.type] || '•'}</span>
      <span>${esc(e.text || '')}${e.player ? ` — <b>${esc(e.player)}</b>` : ''} <span class="muted small">(${esc(sim.teamName(e.team))})</span></span></li>`).join('')}</ul>`;
  };

  const lineupsHtml = () => {
    if (mode === 'live') {
      if (realLineup && realLineup.length) {
        const side = (id) => realLineup.filter((p) => p.idTeam === id && p.strSubstitute !== 'Yes');
        return `<div class="lineups"><div><h4>${esc(match.home)}</h4><ol>${side(match.homeId).map((p) => `<li>${esc(p.strPlayer)}</li>`).join('')}</ol></div>
          <div><h4>${esc(match.away)}</h4><ol>${side(match.awayId).map((p) => `<li>${esc(p.strPlayer)}</li>`).join('')}</ol></div></div>`;
      }
      return '<div class="empty">Onzes ainda não disponíveis.</div>';
    }
    return `<div class="lineups"><div><h4>Juventus (4-3-3)</h4><ol>${xi.map((p) => `<li>${esc(p.name)}</li>`).join('')}</ol></div>
      <div><h4>${esc(match.away)}</h4><p class="muted small">Onze do adversário não disponível no modo demonstração.</p></div></div>`;
  };

  const renderBody = () => {
    const body = $('#mcBody');
    if (!body) return;
    body.innerHTML = tab === 'stats' ? statsHtml() : tab === 'events' ? eventsHtml() : lineupsHtml();
  };

  $('#mcTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    tab = b.dataset.t;
    $('#mcTabs').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    renderBody();
  });

  sim.on('event', (ev) => {
    if (ev.type === 'goal-fx') {
      const f = $('#flash'); f.textContent = 'GOLO!'; f.classList.add('show');
      if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
      setTimeout(() => f.classList.remove('show'), 1900);
      const juveGoal = ev.team === juveSide;
      toast(juveGoal ? '⚪⚫ GOLO DA JUVENTUS!' : `Golo do ${sim.teamName(ev.team)}`);
    }
    if (ev.type === 'ft') toast('Fim do jogo');
  });

  // loop de animação
  let raf, last = performance.now(), uiAcc = 0;
  const loop = (t) => {
    const dt = Math.min(100, t - last); last = t;
    sim.update(dt);
    renderer.draw(t);
    uiAcc += dt;
    if (uiAcc > 250) { uiAcc = 0; updateHead(); if (tab !== 'lineups') renderBody(); }
    raf = requestAnimationFrame(loop);
  };
  updateHead(); renderBody();
  raf = requestAnimationFrame(loop);

  // controlos demo
  if (mode === 'demo') {
    $('#speed').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      sim.speed = +b.dataset.v;
      $('#speed').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    });
    $('#restart').onclick = () => { cancelAnimationFrame(raf); renderer.destroy(); live('demo'); };
  }

  // sincronização com a API em jogos reais
  let poll = null;
  if (mode === 'live') {
    const sync = async () => {
      try {
        const ev = await api.getEvent(match.id);
        if (ev) { sim.setRealScore(ev.hs ?? sim.score.h, ev.as ?? sim.score.a); sim.syncClock(ev.status); }
        const [st, tl, lu] = await Promise.all([api.getEventStats(match.id), api.getEventTimeline(match.id), realLineup ? null : api.getLineup(match.id)]);
        if (st) sim.realStats = st;
        if (tl) realTimeline = tl;
        if (lu) realLineup = lu;
        const u = $('#lvUpd'); if (u) u.textContent = 'Atualizado às ' + fmtTime(new Date()) + ' · atualiza a cada 30 s';
      } catch {
        const u = $('#lvUpd'); if (u) u.textContent = 'Sem ligação — a tentar de novo…';
      }
    };
    sync();
    poll = setInterval(sync, 30000);
  }

  const onVis = () => { last = performance.now(); };
  document.addEventListener('visibilitychange', onVis);

  cleanup = () => {
    cancelAnimationFrame(raf); clearInterval(poll); renderer.destroy();
    document.removeEventListener('visibilitychange', onVis);
  };
}

function possBar(h, a) {
  return `<div class="muted small" style="text-align:center;margin-bottom:6px">Posse de bola</div>
    <div class="poss-big"><div class="h" style="flex:${Math.max(h, 8)}">${h}%</div><div class="a" style="flex:${Math.max(a, 8)}">${a}%</div></div>`;
}
function statRow(label, h, a) {
  const t = h + a || 1;
  return `<div class="stat-row"><div class="lbl"><b>${h}</b><span>${esc(label)}</span><b>${a}</b></div>
    <div class="bars"><div class="h"><i style="width:${(h / t) * 100}%"></i></div><div class="a"><i style="width:${(a / t) * 100}%"></i></div></div></div>`;
}

function buildXI(list) {
  const by = (p) => list.filter((x) => x.pos === p);
  const xi = [...by('Guarda-redes').slice(0, 1), ...by('Defesa').slice(0, 4), ...by('Médio').slice(0, 3), ...by('Avançado').slice(0, 3)];
  return xi.length >= 11 ? xi : SQUAD_FALLBACK.slice(0, 11);
}

async function matchPreview(m) {
  view.innerHTML = `${heroCard(m, false)}
    <div class="notice">O campo ao vivo fica disponível automaticamente quando o jogo começar.</div>
    <a class="btn block" href="#/ao-vivo/demo" style="margin-top:12px">▶ Ver jogo de demonstração</a>
    <a class="btn block primary" href="#/previsoes" style="margin-top:8px">Fazer a minha previsão</a>${disclaimer}`;
  startCountdown(m);
}

async function matchReport(m) {
  view.innerHTML = `<div class="mc-head"><div class="muted small">${esc(m.comp || '')} · ${fmtDate(m.date, { day: 'numeric', month: 'long', year: 'numeric' })}</div>
    <div class="versus"><div class="team">${badge(m.home, m.homeBadge)}${esc(m.home)}</div>
    <div><div class="score">${m.hs ?? '-'} - ${m.as ?? '-'}</div><div class="mc-clock ft">Terminado</div></div>
    <div class="team">${badge(m.away, m.awayBadge)}${esc(m.away)}</div></div></div>
    <div class="card" style="margin-top:12px" id="rep">${skeleton(2)}</div>
    ${m.video ? `<a class="btn block" style="margin-top:12px" href="${esc(m.video)}" target="_blank" rel="noopener">▶ Ver resumo</a>` : ''}${disclaimer}`;
  const [st, tl] = await Promise.all([api.getEventStats(m.id), api.getEventTimeline(m.id)]);
  let html = '';
  if (tl && tl.length) {
    html += `<h4 style="margin:0 0 6px">Eventos</h4><ul class="events">${tl.map((e) => `<li class="${e.idTeam === m.awayId ? 'away' : ''}"><span class="min">${esc(e.intTime || '')}'</span><span class="ev-ico">${/goal/i.test(e.strTimeline) ? '⚽' : /card/i.test(e.strTimeline) ? '▮' : '•'}</span><span>${esc(e.strPlayer || '')} <span class="muted small">${esc(e.strTimelineDetail || e.strTimeline || '')}</span></span></li>`).join('')}</ul>`;
  }
  if (st && st.length) {
    const pos = st.find((r) => /possession/i.test(r.strStat));
    html += `<h4 style="margin:16px 0 6px">Estatísticas</h4>` + (pos ? possBar(+pos.intHome, +pos.intAway) : '') + st.filter((r) => r !== pos).map((r) => statRow(r.strStat, +r.intHome || 0, +r.intAway || 0)).join('');
  }
  $('#rep').innerHTML = html || '<div class="empty">Sem detalhes adicionais disponíveis para este jogo.</div>';
}

// ---------------------------------------------------------------- indicador "ao vivo" na barra + PWA
async function checkLiveBadge() {
  try {
    const r = await api.getFixtures();
    const lv = r.data.some((m) => api.isLive(m));
    document.querySelector('.live-tab').classList.toggle('is-live', lv);
  } catch { /* */ }
}
setInterval(checkLiveBadge, 60000);

let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => { /* */ });
}

router();
checkLiveBadge();
