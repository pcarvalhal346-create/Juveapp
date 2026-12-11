import * as api from './api.js';
import { MatchSim, PitchRenderer, STAT_KEYS } from './live.js';
import { CLUB, TROPHIES, HISTORY, LEGENDS, SQUAD_FALLBACK, QUIZ, NEWS_FEEDS } from './data.js';

const view = document.getElementById('view');
const $ = (s, el = document) => el.querySelector(s);
const esc = (s = '') => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get: (k, d) => { try { const v = localStorage.getItem('u:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('u:' + k, JSON.stringify(v)); } catch { /* */ } },
};

let cleanup = null;           // função para limpar timers da página atual
let forceRefresh = false;
const addCleanup = (fn) => { const prev = cleanup; cleanup = () => { if (prev) prev(); fn(); }; };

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
const shortName = (n = '') => n.replace(/^(AC|AS|SS|SSC|US|FC|ACF|Hellas)\s+/i, '').replace(/\s+(FC|Calcio|1907|1913|1919)$/i, '');

// Emblema da Juventus vindo da API (igual às restantes equipas); riscas se não houver ligação.
let juveBadge = null;
try { juveBadge = JSON.parse(localStorage.getItem('c:badge:' + api.TEAM_ID))?.data || null; } catch { /* */ }
api.getTeamBadge().then((b) => { if (b && b !== juveBadge) { juveBadge = b; if (!location.hash.includes('ao-vivo')) router(); } }).catch(() => {});

function badge(name, url, cls = '') {
  if (isJuveName(name)) url = url || juveBadge;
  if (isJuveName(name) && !url) return `<span class="badge juve ${cls}" aria-hidden="true"></span>`;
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
const disclaimer = `<footer class="disclaimer">App de adeptos, <b>não oficial</b>. Sem qualquer ligação à Juventus FC.<br>Dados: TheSportsDB · Notícias: Google News e respetivas fontes · Vídeos: YouTube.</footer>`;
const sectionTitle = (t, href, label = 'Ver tudo') => `<div class="section-title"><h2>${t}</h2>${href ? `<a href="${href}">${label} ›</a>` : ''}</div>`;

/** Carrossel horizontal com scroll-snap, pontos e setas (teclado). */
function carousel(id, slides, cls = '') {
  return `<div class="carousel ${cls}" id="${id}" tabindex="0">${slides.join('')}</div>`;
}
function wireDots(id, dotsId) {
  const c = document.getElementById(id), d = document.getElementById(dotsId);
  if (!c || !d) return;
  const n = c.children.length;
  d.innerHTML = Array.from({ length: n }, (_, i) => `<button aria-label="Slide ${i + 1}" data-i="${i}"></button>`).join('');
  const upd = () => {
    const i = Math.round(c.scrollLeft / c.clientWidth);
    [...d.children].forEach((b, k) => b.classList.toggle('on', k === i));
  };
  c.addEventListener('scroll', () => requestAnimationFrame(upd), { passive: true });
  d.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) c.children[+b.dataset.i].scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' }); });
  upd();
  // auto-avanço suave
  const t = setInterval(() => {
    if (!c.isConnected) return clearInterval(t);
    if (document.hidden || c.matches(':hover')) return;
    const i = Math.round(c.scrollLeft / c.clientWidth);
    c.scrollTo({ left: ((i + 1) % n) * c.clientWidth, behavior: 'smooth' });
  }, 6000);
  addCleanup(() => clearInterval(t));
}

// cache em memória para o leitor de artigos
const newsMem = {};

// ---------------------------------------------------------------- router
const routes = {
  '': home, 'noticias': news, 'artigo': article, 'videos': videos, 'jogos': fixtures, 'ao-vivo': live,
  'classificacao': table, 'equipa': squad, 'plantel': squad, 'jogador': player, 'mais': more, 'clube': club,
  'quiz': quiz, 'previsoes': predictions, 'alertas': alerts, 'sobre': about,
};
const TAB_OF = { '': 'home', noticias: 'noticias', artigo: 'noticias', videos: 'noticias', jogos: 'jogos', classificacao: 'jogos', 'ao-vivo': 'ao-vivo', equipa: 'equipa', plantel: 'equipa', jogador: 'equipa' };

async function router() {
  if (cleanup) { try { cleanup(); } catch { /* */ } cleanup = null; }
  const [path, ...args] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const fn = routes[path] || home;
  const tab = TAB_OF[path] || (routes[path] ? 'mais' : 'home');
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  window.scrollTo(0, 0);
  view.innerHTML = '';
  try { await fn(...args); } catch (e) { console.error(e); view.innerHTML = `<div class="empty">Ocorreu um erro ao carregar esta página.<br><button class="btn" onclick="location.reload()">Tentar de novo</button></div>`; }
  forceRefresh = false;
}
window.addEventListener('hashchange', router);
document.getElementById('refreshBtn').addEventListener('click', () => { forceRefresh = true; toast('A atualizar…'); router(); });

// ---------------------------------------------------------------- INÍCIO
async function home() {
  view.innerHTML = `
    <section class="bleed"><div id="heroNews">${skeleton(1)}</div><div class="dots" id="heroDots"></div></section>
    <div id="liveStrip"></div>
    ${sectionTitle('Próximo jogo', '#/jogos', 'Calendário')}
    <section id="nextMatch">${skeleton(1)}</section>
    ${sectionTitle('Jogos', '#/jogos')}
    <section id="homeMatches">${skeleton(1)}</section>
    ${sectionTitle('Vídeos', '#/videos')}
    <section id="homeVideos">${skeleton(1)}</section>
    ${sectionTitle('Mais notícias', '#/noticias')}
    <section id="homeNews" class="news">${skeleton(3)}</section>
    ${sectionTitle('Serie A', '#/classificacao', 'Classificação')}
    <section id="homeTable" class="card" style="padding:4px 8px">${skeleton(1)}</section>
    ${sectionTitle('Equipa', '#/equipa', 'Plantel')}
    <section id="homeSquad">${skeleton(1)}</section>
    <div class="promo-row">
      <a class="promo" href="#/previsoes"><b>Previsões</b><span>Acerta no resultado e soma pontos</span></a>
      <a class="promo" href="#/quiz"><b>Quiz</b><span>Quanto sabes sobre a Vecchia Signora?</span></a>
    </div>
    ${disclaimer}`;

  // jogos
  api.getFixtures(forceRefresh).then((fx) => {
    const now = Date.now();
    const liveM = fx.data.find((m) => api.isLive(m, now));
    const next = fx.data.find((m) => new Date(m.date).getTime() > now && !api.isFinished(m, now));
    if (liveM) {
      $('#liveStrip').innerHTML = `<a class="live-strip" href="#/ao-vivo/${liveM.id}"><span class="chip live">Ao vivo</span>
        <b>${esc(shortName(liveM.home))} ${liveM.hs ?? 0} - ${liveM.as ?? 0} ${esc(shortName(liveM.away))}</b><span>Ver jogo ›</span></a>`;
    }
    $('#nextMatch').innerHTML = next ? nextCard(next) : `<div class="card empty">Sem jogos agendados de momento.</div>`;
    if (next) startCountdown(next);
    const past = fx.data.filter((m) => api.isFinished(m, now)).slice(-3);
    const fut = fx.data.filter((m) => !api.isFinished(m, now)).slice(0, 5);
    const list = [...past, ...fut];
    $('#homeMatches').innerHTML = list.length ? carousel('mCar', list.map(matchMini), 'peek') : '<div class="card empty">Sem jogos.</div>';
    const mc = $('#mCar'); if (mc && past.length) mc.scrollLeft = Math.max(0, (past.length - 1)) * 170;
    $('#nextMatch').insertAdjacentHTML('beforeend', staleNote(fx));
  }).catch(() => {
    $('#nextMatch').innerHTML = `<div class="card empty">Não foi possível carregar os jogos.<br><br><a class="btn primary" href="#/ao-vivo/demo">Ver jogo de demonstração</a></div>`;
    $('#homeMatches').innerHTML = '';
  });

  // notícias: destaques com imagem (Itália tem fotos) + notícias PT
  const lang = store.get('lang', 'pt');
  Promise.allSettled([api.getNews(lang, forceRefresh), api.getNews('it', forceRefresh)]).then(([a, b]) => {
    const main = a.status === 'fulfilled' ? a.value.data : [];
    const it = b.status === 'fulfilled' ? b.value.data : [];
    newsMem[lang] = main; newsMem.it = it;
    const withImg = [...main.map((x, i) => [lang, i, x]), ...it.map((x, i) => ['it', i, x])].filter(([, , x]) => x.img)
      .sort((p, q) => new Date(q[2].date || 0) - new Date(p[2].date || 0)).slice(0, 5);
    const heroItems = withImg.length >= 3 ? withImg : main.slice(0, 5).map((x, i) => [lang, i, x]);
    if (!heroItems.length) {
      $('#heroNews').innerHTML = `<div class="hero-slide"><div class="hs-img ph"></div><div class="hs-txt"><h3>Notícias indisponíveis</h3><span>Verifica a ligação e toca em ⟳</span></div></div>`;
    } else {
      $('#heroNews').innerHTML = carousel('heroCar', heroItems.map(([k, i, x]) => heroSlide(k, i, x)));
      wireDots('heroCar', 'heroDots');
    }
    const used = new Set(heroItems.map(([, , x]) => x.title));
    const rest = main.map((x, i) => [lang, i, x]).filter(([, , x]) => !used.has(x.title)).slice(0, 6);
    $('#homeNews').innerHTML = rest.length ? rest.map(([k, i, x]) => newsItem(k, i, x)).join('') : '<div class="card empty">Sem mais notícias.</div>';
  });

  // vídeos
  api.getVideos(forceRefresh).then((v) => {
    $('#homeVideos').innerHTML = carousel('vCar', v.data.filter((x) => !x.short).slice(0, 8).map(videoCard), 'peek');
  }).catch(() => { $('#homeVideos').innerHTML = '<div class="card empty small">Vídeos indisponíveis neste momento.</div>'; });

  // classificação (excerto)
  api.getTable(forceRefresh).then((r) => {
    const t = r.data; const ji = t.findIndex((x) => x.id === api.TEAM_ID);
    const from = Math.max(0, Math.min(t.length - 5, ji - 2));
    $('#homeTable').innerHTML = tableHtml(t.slice(from, from + 5), t.length, true);
  }).catch(() => { $('#homeTable').innerHTML = '<div class="empty small">Classificação indisponível.</div>'; });

  // equipa
  loadSquad().then(({ list }) => {
    $('#homeSquad').innerHTML = carousel('sCar', list.slice(0, 14).map(playerCard), 'peek');
  });
}

function heroSlide(k, i, x) {
  return `<a class="hero-slide" href="#/artigo/${k}/${i}">
    ${x.img ? `<img class="hs-img" src="${esc(x.img)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'hs-img ph'}))">` : '<div class="hs-img ph"></div>'}
    <div class="hs-txt"><span class="chip gold">${esc(x.source || 'Notícias')}</span><h3>${esc(x.title)}</h3><span>${ago(x.date)}</span></div></a>`;
}

function nextCard(m) {
  return `<div class="next-card">
    <div class="meta"><span>${esc(m.comp || '')}${m.round ? ' · Jornada ' + esc(m.round) : ''}</span><span>${esc(m.venue || '')}</span></div>
    <div class="versus">
      <div class="team">${badge(m.home, m.homeBadge)}${esc(shortName(m.home))}</div>
      <div class="vs-col"><div class="kick">${fmtTime(m.date)}</div><div class="muted small">${fmtDate(m.date, { weekday: 'short', day: 'numeric', month: 'short' })}</div></div>
      <div class="team">${badge(m.away, m.awayBadge)}${esc(shortName(m.away))}</div>
    </div>
    <div class="countdown" id="countdown"></div>
    <div class="btn-row">
      <a class="btn primary" href="#/ao-vivo/${m.id}">Centro de jogo</a>
      <button class="btn" data-ics="${m.id}">＋ Calendário</button>
    </div></div>`;
}

function matchMini(m) {
  const now = Date.now();
  const done = api.isFinished(m, now), lv = api.isLive(m, now);
  const r = result(m);
  const mid = lv ? `<span class="chip live">Live</span><b class="mm-score">${m.hs ?? 0} - ${m.as ?? 0}</b>`
    : done && m.hs != null ? `<b class="mm-score">${m.hs} - ${m.as}</b><span class="res-tag ${r}">${r}</span>`
      : `<b class="mm-score">${fmtTime(m.date)}</b>`;
  return `<a class="match-mini" href="#/ao-vivo/${m.id}">
    <div class="muted small">${fmtDate(m.date, { day: 'numeric', month: 'short' })} · ${esc((m.comp || '').replace('Italian ', ''))}</div>
    <div class="mm-row">${badge(m.home, m.homeBadge, 'sm')}<span>${esc(shortName(m.home))}</span></div>
    <div class="mm-row">${badge(m.away, m.awayBadge, 'sm')}<span>${esc(shortName(m.away))}</span></div>
    <div class="mm-foot">${mid}</div></a>`;
}

function videoCard(v) {
  return `<button class="video-card" data-video="${esc(v.id)}" data-title="${esc(v.title)}">
    <div class="vc-img"><img src="${esc(v.thumb)}" alt="" loading="lazy"><span class="play">▶</span></div>
    <b>${esc(v.title)}</b><span class="muted small">${ago(v.date)}</span></button>`;
}

function playerCard(p) {
  const inner = `<div class="ph">${p.num ? `<span class="num">${esc(p.num)}</span>` : ''}${p.img ? `<img src="${esc(p.img)}" alt="" loading="lazy">` : `<span class="ini">${esc(initials(p.name))}</span>`}</div>
    <div class="info"><b>${esc(p.name)}</b><span>${esc(p.pos)}${p.nat ? ' · ' + esc(p.nat) : ''}</span></div>`;
  return p.id ? `<a class="player" href="#/jogador/${esc(p.id)}">${inner}</a>` : `<div class="player">${inner}</div>`;
}

function startCountdown(m) {
  const el = $('#countdown');
  if (!el) return;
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
  addCleanup(() => clearInterval(id));
}

function newsItem(k, i, it) {
  const thumb = it.img ? `<img class="thumb" src="${esc(it.img)}" alt="" loading="lazy">` : `<div class="thumb">${esc((it.source || 'NEWS').slice(0, 18))}</div>`;
  return `<a class="news-item" href="#/artigo/${k}/${i}">
    ${thumb}<div><h3>${esc(it.title)}</h3><div class="src">${esc(it.source || '')}${it.date ? ' · ' + ago(it.date) : ''}</div></div></a>`;
}

// ---------------------------------------------------------------- NOTÍCIAS
async function news() {
  const lang = store.get('lang', 'pt');
  view.innerHTML = `<h1 class="page">Notícias</h1>
    <div class="seg" id="langs">${Object.entries(NEWS_FEEDS).map(([k, f]) => `<button data-l="${k}" class="${k === lang ? 'on' : ''}">${f.label}</button>`).join('')}<a class="seg-link" href="#/videos">▶ Vídeos</a></div>
    <div id="newsList" class="news" style="margin-top:12px">${skeleton(5)}</div>${disclaimer}`;
  $('#langs').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    store.set('lang', b.dataset.l); news();
  });
  try {
    const r = await api.getNews(lang, forceRefresh);
    newsMem[lang] = r.data;
    const [first, ...rest] = r.data;
    $('#newsList').innerHTML = (first ? `<div class="bleed-sm">${heroSlide(lang, 0, first)}</div>` : '') + rest.map((it, i) => newsItem(lang, i + 1, it)).join('') + staleNote(r);
  } catch {
    $('#newsList').innerHTML = `<div class="empty">Não foi possível carregar as notícias.<br>Verifica a ligação e toca em ⟳.</div>`;
  }
}

async function article(k = 'pt', i = '0') {
  let list = newsMem[k];
  if (!list) { try { list = (await api.getNews(k)).data; newsMem[k] = list; } catch { list = []; } }
  const it = list[+i];
  if (!it) { view.innerHTML = '<div class="empty">Notícia não encontrada.<br><br><a class="btn" href="#/noticias">Voltar às notícias</a></div>'; return; }
  const related = list.filter((x, j) => j !== +i).slice(0, 4);
  view.innerHTML = `<a class="back" href="#/noticias">‹ Notícias</a>
    <article class="reader">
      ${it.img ? `<img class="reader-img" src="${esc(it.img)}" alt="">` : '<div class="reader-img ph"></div>'}
      <div class="reader-meta"><span class="chip gold">${esc(it.source || '')}</span><span class="muted small">${it.date ? fmtDate(it.date, { day: 'numeric', month: 'long', year: 'numeric' }) + ' · ' + fmtTime(it.date) : ''}</span></div>
      <h1>${esc(it.title)}</h1>
      ${it.excerpt && it.excerpt.length > 60 ? `<p class="lead">${esc(it.excerpt)}</p>` : ''}
      <a class="btn primary block" href="${esc(it.link)}" target="_blank" rel="noopener">Ler artigo completo em ${esc(it.source || 'site original')} ↗</a>
      <button class="btn block" id="shareBtn" style="margin-top:8px">Partilhar</button>
    </article>
    ${related.length ? sectionTitle('Mais notícias') + `<div class="news">${related.map((x) => newsItem(k, list.indexOf(x), x)).join('')}</div>` : ''}${disclaimer}`;
  $('#shareBtn').onclick = async () => {
    try {
      if (navigator.share) await navigator.share({ title: it.title, url: it.link });
      else { await navigator.clipboard.writeText(it.link); toast('Link copiado'); }
    } catch { /* cancelado */ }
  };
}

// ---------------------------------------------------------------- VÍDEOS
async function videos() {
  view.innerHTML = `<a class="back" href="#/noticias">‹ Notícias</a><h1 class="page">Vídeos</h1>
    <div class="seg" id="vTabs"><button class="on" data-t="v">Vídeos</button><button data-t="s">Shorts</button></div>
    <div id="vList" class="video-grid" style="margin-top:12px">${skeleton(3)}</div>
    <p class="muted small">Vídeos públicos do canal oficial do clube no YouTube.</p>${disclaimer}`;
  try {
    const r = await api.getVideos(forceRefresh);
    const render = (t) => {
      const l = r.data.filter((x) => (t === 's' ? x.short : !x.short));
      $('#vList').innerHTML = l.length ? l.map(videoCard).join('') : '<div class="empty">Sem vídeos.</div>';
    };
    render('v');
    $('#vTabs').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      $('#vTabs').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      render(b.dataset.t);
    });
  } catch {
    $('#vList').innerHTML = '<div class="empty">Vídeos indisponíveis neste momento.</div>';
  }
}

function openVideo(id, title) {
  const m = document.createElement('div');
  m.className = 'modal';
  m.innerHTML = `<div class="modal-box"><div class="modal-head"><b>${esc(title || '')}</b><button class="icon-btn" aria-label="Fechar">✕</button></div>
    <div class="video-frame"><iframe src="https://www.youtube-nocookie.com/embed/${esc(id)}?autoplay=1&rel=0&playsinline=1" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen title="${esc(title || 'Vídeo')}"></iframe></div>
    <a class="btn block" href="https://www.youtube.com/watch?v=${esc(id)}" target="_blank" rel="noopener" style="margin-top:10px">Abrir no YouTube ↗</a></div>`;
  const close = () => { m.remove(); window.removeEventListener('hashchange', close); };
  m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('.modal-head button')) close(); });
  window.addEventListener('hashchange', close);
  document.body.appendChild(m);
}

document.addEventListener('click', (e) => {
  const v = e.target.closest('[data-video]');
  if (v) { e.preventDefault(); openVideo(v.dataset.video, v.dataset.title); }
  const c = e.target.closest('[data-ics]');
  if (c) { e.preventDefault(); downloadIcs(c.dataset.ics); }
});

// ---------------------------------------------------------------- calendário (.ics)
async function downloadIcs(id) {
  let list = [];
  try { list = (await api.getFixtures()).data; } catch { /* */ }
  const now = Date.now();
  const sel = id === 'all' ? list.filter((m) => new Date(m.date) > now) : list.filter((m) => m.id === id);
  if (!sel.length) { toast('Sem jogos para adicionar'); return; }
  const z = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const escI = (s = '') => String(s).replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
  const ev = sel.map((m) => [
    'BEGIN:VEVENT', `UID:bianconeri-${m.id}@fanapp`, `DTSTAMP:${z(Date.now())}`,
    `DTSTART:${z(m.date)}`, `DTEND:${z(new Date(m.date).getTime() + 115 * 60e3)}`,
    `SUMMARY:${escI(`⚽ ${m.home} vs ${m.away}`)}`, `LOCATION:${escI(m.venue || '')}`, `DESCRIPTION:${escI(m.comp || '')}`,
    'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', 'DESCRIPTION:O jogo começa daqui a 30 minutos', 'END:VALARM', 'END:VEVENT',
  ].join('\r\n')).join('\r\n');
  const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Bianconeri Fan App//PT\r\nCALSCALE:GREGORIAN\r\n${ev}\r\nEND:VCALENDAR\r\n`;
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: id === 'all' ? 'jogos-juventus.ics' : `jogo-${id}.ics` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast(sel.length > 1 ? `${sel.length} jogos prontos a adicionar ao calendário` : 'Jogo pronto a adicionar ao calendário');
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
    <div class="seg" id="fxTabs"><button data-t="next" class="on">Calendário</button><button data-t="past">Resultados</button><a class="seg-link" href="#/classificacao">Classificação</a></div>
    <div id="fxList" style="margin-top:6px">${skeleton(4)}</div>
    <button class="btn block" data-ics="all" style="margin-top:16px">＋ Adicionar todos os jogos ao calendário do telemóvel</button>
    <a class="btn block" href="#/ao-vivo/demo" style="margin-top:8px">▶ Experimentar o campo ao vivo (demonstração)</a>${disclaimer}`;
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
function tableHtml(rows, n, compact = false) {
  return `<table class="standings"><thead><tr><th>#</th><th style="text-align:left">Equipa</th><th>J</th>${compact ? '' : '<th>V</th><th>E</th><th>D</th>'}<th>DG</th><th>Pts</th></tr></thead><tbody>
    ${rows.map((t) => {
      const z = t.pos <= 4 ? 'zone-cl' : t.pos <= 6 ? 'zone-el' : t.pos > n - 3 ? 'zone-rel' : '';
      return `<tr class="${t.id === api.TEAM_ID ? 'me' : ''}"><td class="pos ${z}">${t.pos}</td><td class="tn">${badge(t.team, t.badge, 'sm')}${esc(shortName(t.team))}</td><td>${t.p}</td>${compact ? '' : `<td>${t.w}</td><td>${t.d}</td><td>${t.l}</td>`}<td>${t.gd > 0 ? '+' : ''}${t.gd}</td><td><b>${t.pts}</b></td></tr>`;
    }).join('')}</tbody></table>`;
}

async function table() {
  view.innerHTML = `<a class="back" href="#/jogos">‹ Jogos</a><h1 class="page">Serie A — Classificação</h1><div id="tbl" class="card" style="padding:6px">${skeleton(6)}</div>
    <div class="small muted" style="margin:10px 4px;display:flex;gap:14px;flex-wrap:wrap">
      <span><i class="lg" style="background:#3b82f6"></i> Liga dos Campeões</span>
      <span><i class="lg" style="background:#f59e0b"></i> Liga Europa / Conference</span>
      <span><i class="lg" style="background:#ef4444"></i> Despromoção</span></div>${disclaimer}`;
  try {
    const r = await api.getTable(forceRefresh);
    $('#tbl').innerHTML = tableHtml(r.data, r.data.length) + staleNote(r);
  } catch {
    $('#tbl').innerHTML = `<div class="empty">Classificação indisponível neste momento.</div>`;
  }
}

// ---------------------------------------------------------------- EQUIPA
async function loadSquad() {
  try { const r = await api.getSquad(forceRefresh); return { list: r.data, note: staleNote(r) }; }
  catch { return { list: SQUAD_FALLBACK, note: `<div class="notice">Lista de referência guardada na app — pode não refletir o plantel atual.</div>` }; }
}

async function squad() {
  view.innerHTML = `<h1 class="page">Equipa principal</h1>
    <div class="seg" id="posTabs"><button class="on" data-p="">Todos</button><button data-p="Guarda-redes">Guarda-redes</button><button data-p="Defesa">Defesas</button><button data-p="Médio">Médios</button><button data-p="Avançado">Avançados</button></div>
    <div id="sq" style="margin-top:6px">${skeleton(4)}</div>
    <a class="btn block" href="#/clube" style="margin-top:16px">História, títulos e lendas do clube</a>${disclaimer}`;
  const { list, note } = await loadSquad();
  const groups = ['Guarda-redes', 'Defesa', 'Médio', 'Avançado'];
  const render = (only) => {
    $('#sq').innerHTML = groups.filter((g) => !only || g === only).map((g) => {
      const ps = list.filter((p) => p.pos === g).sort((a, b) => (+a.num || 99) - (+b.num || 99));
      if (!ps.length) return '';
      return `<div class="month">${g === 'Guarda-redes' ? g : g + 's'}</div><div class="squad">${ps.map(playerCard).join('')}</div>`;
    }).join('') + note;
  };
  render('');
  $('#posTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $('#posTabs').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    render(b.dataset.p);
  });
}

async function player(id) {
  const { list } = await loadSquad();
  const p = list.find((x) => x.id === id);
  if (!p) { view.innerHTML = '<div class="empty">Jogador não encontrado.<br><br><a class="btn" href="#/equipa">Voltar à equipa</a></div>'; return; }
  const age = p.born ? Math.floor((Date.now() - new Date(p.born)) / (365.25 * 86400e3)) : null;
  const facts = [
    ['Posição', p.pos], ['Número', p.num], ['Nacionalidade', p.nat],
    ['Data de nascimento', p.born ? fmtDate(p.born, { day: 'numeric', month: 'long', year: 'numeric' }) + (age ? ` (${age} anos)` : '') : ''],
    ['Naturalidade', p.birthPlace], ['Altura', p.height], ['Peso', p.weight], ['Pé', p.foot === 'Left' ? 'Esquerdo' : p.foot === 'Right' ? 'Direito' : p.foot],
  ].filter(([, v]) => v);
  const idx = list.indexOf(p);
  const sameLine = list.filter((x) => x.pos === p.pos && x !== p).slice(0, 8);
  view.innerHTML = `<a class="back" href="#/equipa">‹ Equipa</a>
    <div class="player-hero">
      <div class="ph-num">${esc(p.num || '')}</div>
      ${p.img ? `<img src="${esc(p.img)}" alt="">` : `<span class="ini">${esc(initials(p.name))}</span>`}
      <div class="ph-name"><span>${esc(p.pos)}</span><h1>${esc(p.name)}</h1></div>
    </div>
    <div class="facts">${facts.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>
    ${p.desc ? `${sectionTitle('Biografia')}<div class="card bio">${esc(p.desc).replace(/\n+/g, '<br><br>')}</div>` : ''}
    ${sameLine.length ? sectionTitle(p.pos === 'Guarda-redes' ? 'Outros guarda-redes' : `Outros ${p.pos.toLowerCase()}s`) + carousel('pl2', sameLine.map(playerCard), 'peek') : ''}
    ${disclaimer}`;
  void idx;
}

// ---------------------------------------------------------------- MAIS
function more() {
  const items = [
    ['ao-vivo/demo', '▶', 'Jogo de demonstração', 'Experimenta o campo ao vivo'],
    ['classificacao', '≡', 'Classificação', 'Tabela da Serie A'],
    ['videos', '◉', 'Vídeos', 'Golos, resumos e bastidores'],
    ['previsoes', '?', 'Previsões', 'Prevê o resultado (só por diversão, sem dinheiro)'],
    ['quiz', '★', 'Quiz bianconero', 'Quanto sabes sobre a Vecchia Signora?'],
    ['clube', '♜', 'O Clube', 'História, títulos e lendas'],
    ['alertas', '♪', 'Alertas', 'Avisos de golos e início dos jogos'],
    ['sobre', 'i', 'Sobre a app', 'Fontes de dados e privacidade'],
  ];
  view.innerHTML = `<h1 class="page">Mais</h1><div class="menu">${items.map(([h, i, t, s]) => `<a href="#/${h}"><span class="mi">${i}</span><div><b>${t}</b><span>${s}</span></div><span class="chev">›</span></a>`).join('')}</div>
    <div class="card" style="margin-top:16px" id="installCard" hidden><b>Instalar a app</b><p class="muted small">Adiciona a app ao ecrã principal para a abrires como uma app normal.</p><button class="btn primary block" id="installBtn">Instalar</button></div>
    <div class="notice">iPhone: no Safari toca em <b>Partilhar</b> → <b>Adicionar ao ecrã principal</b>. Android: menu ⋮ → <b>Instalar app</b>.</div>${disclaimer}`;
  if (deferredInstall) {
    $('#installCard').hidden = false;
    $('#installBtn').onclick = async () => { deferredInstall.prompt(); deferredInstall = null; $('#installCard').hidden = true; };
  }
}

function alerts() {
  const prefs = store.get('alerts', { goals: false, kickoff: false });
  const supported = 'Notification' in window;
  const perm = supported ? Notification.permission : 'unsupported';
  view.innerHTML = `<a class="back" href="#/mais">‹ Mais</a><h1 class="page">Alertas</h1>
    <div class="card">
      <label class="switch-row"><div><b>Golos</b><span>Aviso quando há golo num jogo da Juventus</span></div><input type="checkbox" id="aGoals" ${prefs.goals ? 'checked' : ''}></label>
      <label class="switch-row"><div><b>Início do jogo</b><span>Aviso quando o jogo começa</span></div><input type="checkbox" id="aKick" ${prefs.kickoff ? 'checked' : ''}></label>
    </div>
    <div class="notice">${!supported ? 'Este browser não suporta notificações. No iPhone, instala primeiro a app no ecrã principal (iOS 16.4 ou mais recente).'
      : perm === 'denied' ? 'As notificações estão bloqueadas nas definições do browser para esta app.'
        : 'Sem conta e sem servidor: os alertas funcionam enquanto a app estiver aberta ou em segundo plano. Para nunca perder um jogo, usa também “Adicionar ao calendário” — avisa 30 minutos antes.'}</div>
    <button class="btn block" data-ics="all" style="margin-top:12px">＋ Adicionar todos os jogos ao calendário</button>`;
  const save = async () => {
    const p = { goals: $('#aGoals').checked, kickoff: $('#aKick').checked };
    if ((p.goals || p.kickoff) && supported && Notification.permission === 'default') {
      const r = await Notification.requestPermission();
      if (r !== 'granted') { p.goals = p.kickoff = false; $('#aGoals').checked = $('#aKick').checked = false; toast('Permissão de notificações recusada'); }
    }
    store.set('alerts', p); toast('Preferências guardadas');
  };
  $('#aGoals').onchange = save; $('#aKick').onchange = save;
}

async function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) reg.showNotification(title, { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'juve-' + title });
    else new Notification(title, { body, icon: 'icons/icon-192.png' });
  } catch { /* */ }
}

function club() {
  view.innerHTML = `<a class="back" href="#/mais">‹ Mais</a><h1 class="page">O Clube</h1>
    <div class="hero"><div style="font-size:22px;font-weight:800">${CLUB.fullName}</div>
      <div class="muted small" style="margin-top:6px">Fundado a ${CLUB.founded} · ${CLUB.city}</div>
      <div class="muted small">Estádio: ${CLUB.stadium} (${CLUB.capacity} lugares) · Cores: ${CLUB.colors}</div>
      <div style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap">${CLUB.nicknames.map((n) => `<span class="chip gold">${esc(n)}</span>`).join('')}</div></div>
    ${sectionTitle('Palmarés')}
    <div class="trophies">${TROPHIES.map((t) => `<div class="trophy"><b>${t.n}</b><span>${t.t}</span></div>`).join('')}</div>
    ${sectionTitle('História')}
    <div class="timeline">${HISTORY.map(([y, t]) => `<div><b>${y}</b>${esc(t)}</div>`).join('')}</div>
    ${sectionTitle('Lendas')}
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
        <p>${score >= 9 ? 'Fino alla fine! És um verdadeiro bianconero.' : score >= 6 ? 'Muito bem! Mais um pouco e chegas ao topo.' : 'Continua a aprender sobre a Vecchia Signora!'}</p>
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
          <div class="team">${badge(m.home, m.homeBadge)}${esc(shortName(m.home))}<div class="stepper"><button data-s="h-">−</button><b data-v="h">${p.h}</b><button data-s="h+">+</button></div></div>
          <div class="vs">VS</div>
          <div class="team">${badge(m.away, m.awayBadge)}${esc(shortName(m.away))}<div class="stepper"><button data-s="a-">−</button><b data-v="a">${p.a}</b><button data-s="a+">+</button></div></div>
        </div></div>`;
    }).join('') : '<div class="empty">Sem jogos futuros conhecidos.</div>') +
    (past.length ? sectionTitle('Histórico') + past.slice(-8).reverse().map((m) => `<div class="card small" style="margin-top:8px;display:flex;justify-content:space-between"><span>${esc(m.home)} ${m.hs}-${m.as} ${esc(m.away)}</span><span class="muted">tu: ${preds[m.id].h}-${preds[m.id].a}</span></div>`).join('') : '');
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
  view.innerHTML = `<a class="back" href="#/mais">‹ Mais</a><h1 class="page">Sobre</h1><div class="card stack small" style="line-height:1.6">
    <p><b>Bianconeri — Fan App</b> é uma app gratuita feita por e para adeptos. Não é oficial e não tem qualquer ligação à Juventus FC.</p>
    <p><b>Sem conta, sem compras, sem publicidade.</b> Não há login nem registo. As tuas previsões, pontuações e preferências ficam guardadas apenas neste dispositivo.</p>
    <p><b>Fontes:</b> jogos, resultados, classificação e plantel via TheSportsDB (API pública). Notícias via Google News e sites de notícias — cada notícia abre no site original. Vídeos do canal público do clube no YouTube.</p>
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
      if (mode === 'live' && document.hidden && store.get('alerts', {}).goals) notify(juveGoal ? 'GOLO DA JUVENTUS!' : 'Golo', `${match.home} ${sim.score.h} - ${sim.score.a} ${match.away}`);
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
  view.innerHTML = `<a class="back" href="#/jogos">‹ Jogos</a>${nextCard(m)}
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


// ---------------------------------------------------------------- indicador "ao vivo" + alertas + PWA
const lastSeen = store.get('lastSeen', {});
async function checkLive() {
  try {
    const r = await api.getFixtures(true);
    const now = Date.now();
    const lv = r.data.filter((m) => api.isLive(m, now));
    document.querySelector('.live-tab').classList.toggle('is-live', lv.length > 0);
    const prefs = store.get('alerts', {});
    for (const m0 of lv) {
      let m = m0;
      try { m = (await api.getEvent(m0.id)) || m0; } catch { /* */ }
      const prev = lastSeen[m.id];
      const score = `${m.hs ?? 0}-${m.as ?? 0}`;
      if (!prev && prefs.kickoff) notify('O jogo começou!', `${m.home} vs ${m.away}`);
      if (prev && prev !== score && prefs.goals && !location.hash.includes(m.id)) notify('GOLO!', `${m.home} ${m.hs} - ${m.as} ${m.away}`);
      lastSeen[m.id] = score;
    }
    store.set('lastSeen', lastSeen);
  } catch { /* */ }
}
setInterval(checkLive, 60000);

let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => { /* */ });
}

router();
checkLive();
