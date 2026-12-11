// Camada de dados. Fontes públicas e gratuitas, sem registo:
//  - TheSportsDB (jogos, resultados, classificação, plantel)  https://www.thesportsdb.com
//  - Google News RSS (notícias), lido via rss2json / allorigins por causa do CORS
// Tudo é guardado em cache local para funcionar offline.
import { NEWS_FEEDS } from './data.js';

const TSDB_KEY = '123'; // chave pública gratuita da TheSportsDB
const TSDB = `https://www.thesportsdb.com/api/v1/json/${TSDB_KEY}`;
export const TEAM_ID = '133676';   // Juventus
export const TEAM_NAME = 'Juventus';
const SERIE_A = '4332';

export function currentSeason(d = new Date()) {
  const y = d.getFullYear();
  return d.getMonth() >= 6 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

// ---------- cache ----------
function readCache(key) {
  try { return JSON.parse(localStorage.getItem('c:' + key)); } catch { return null; }
}
function writeCache(key, data) {
  try { localStorage.setItem('c:' + key, JSON.stringify({ t: Date.now(), data })); } catch { /* quota */ }
}

async function fetchJSON(url, timeout = 10000) {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(id); }
}

/** Busca com cache: devolve {data, stale, at}. Se a rede falhar usa a cache antiga. */
async function cached(key, ttlMs, loader, force = false) {
  const c = readCache(key);
  if (!force && c && Date.now() - c.t < ttlMs) return { data: c.data, stale: false, at: c.t };
  try {
    const data = await loader();
    writeCache(key, data);
    return { data, stale: false, at: Date.now() };
  } catch (e) {
    if (c) return { data: c.data, stale: true, at: c.t };
    throw e;
  }
}

// ---------- jogos ----------
function parseDate(e) {
  if (e.strTimestamp) {
    const s = e.strTimestamp.endsWith('Z') || /[+-]\d\d:?\d\d$/.test(e.strTimestamp) ? e.strTimestamp : e.strTimestamp + 'Z';
    const d = new Date(s); if (!isNaN(d)) return d;
  }
  const t = (e.strTime && e.strTime !== '00:00:00') ? e.strTime.slice(0, 8) : '12:00:00';
  return new Date(`${e.dateEvent}T${t}Z`);
}

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

export function mapEvent(e) {
  return {
    id: e.idEvent,
    home: e.strHomeTeam, away: e.strAwayTeam,
    homeId: e.idHomeTeam, awayId: e.idAwayTeam,
    homeBadge: e.strHomeTeamBadge || null, awayBadge: e.strAwayTeamBadge || null,
    date: parseDate(e).toISOString(),
    comp: e.strLeague, round: e.intRound, venue: e.strVenue,
    hs: num(e.intHomeScore), as: num(e.intAwayScore),
    status: e.strStatus || '', video: e.strVideo || null, thumb: e.strThumb || null,
  };
}

const isJuve = (e) => e.idHomeTeam === TEAM_ID || e.idAwayTeam === TEAM_ID;

export async function getFixtures(force = false) {
  return cached('fixtures', 10 * 60e3, async () => {
    const season = currentSeason();
    const reqs = [
      fetchJSON(`${TSDB}/eventsnext.php?id=${TEAM_ID}`).then((j) => j.events || []).catch(() => []),
      fetchJSON(`${TSDB}/eventslast.php?id=${TEAM_ID}`).then((j) => j.results || []).catch(() => []),
      fetchJSON(`${TSDB}/eventsseason.php?id=${SERIE_A}&s=${season}`).then((j) => (j.events || []).filter(isJuve)).catch(() => []),
    ];
    const all = (await Promise.all(reqs)).flat();
    if (!all.length) throw new Error('sem dados');
    const byId = new Map();
    all.forEach((e) => byId.set(e.idEvent, mapEvent(e)));
    return [...byId.values()].sort((a, b) => new Date(a.date) - new Date(b.date));
  }, force);
}

export async function getEvent(id) {
  const j = await fetchJSON(`${TSDB}/lookupevent.php?id=${id}`);
  return j.events && j.events[0] ? mapEvent(j.events[0]) : null;
}

/** Estatísticas reais do jogo (quando a API as disponibiliza). */
export async function getEventStats(id) {
  try {
    const j = await fetchJSON(`${TSDB}/lookupeventstats.php?id=${id}`);
    return j.eventstats || null;
  } catch { return null; }
}

export async function getEventTimeline(id) {
  try {
    const j = await fetchJSON(`${TSDB}/lookuptimeline.php?id=${id}`);
    return j.timeline || null;
  } catch { return null; }
}

export async function getLineup(id) {
  try {
    const j = await fetchJSON(`${TSDB}/lookuplineup.php?id=${id}`);
    return j.lineup || null;
  } catch { return null; }
}

const LIVE_STATUSES = ['1H', '2H', 'HT', 'ET', 'P', 'BT', 'LIVE', 'IN PLAY'];
export function isLive(m, now = Date.now()) {
  if (LIVE_STATUSES.includes((m.status || '').toUpperCase())) return true;
  const st = new Date(m.date).getTime();
  const finished = /^(FT|AET|PEN|Match Finished)/i.test(m.status || '');
  return !finished && now >= st && now <= st + 115 * 60e3;
}
export function isFinished(m, now = Date.now()) {
  if (/^(FT|AET|PEN|Match Finished)/i.test(m.status || '')) return true;
  return m.hs !== null && now > new Date(m.date).getTime() + 115 * 60e3;
}

// ---------- classificação ----------
export async function getTable(force = false) {
  return cached('table', 30 * 60e3, async () => {
    const tryS = async (s) => (await fetchJSON(`${TSDB}/lookuptable.php?l=${SERIE_A}&s=${s}`)).table || [];
    let t = await tryS(currentSeason());
    if (!t.length) t = await tryS('');
    if (!t.length) throw new Error('sem tabela');
    return t.map((r) => ({
      pos: +r.intRank, id: r.idTeam, team: r.strTeam, badge: r.strBadge || r.strTeamBadge,
      p: +r.intPlayed, w: +r.intWin, d: +r.intDraw, l: +r.intLoss,
      gf: +r.intGoalsFor, ga: +r.intGoalsAgainst, gd: +r.intGoalDifference, pts: +r.intPoints,
      form: r.strForm || '',
    }));
  }, force);
}

// ---------- plantel ----------
const POS_PT = (p = '') => {
  p = p.toLowerCase();
  if (p.includes('goal')) return 'Guarda-redes';
  if (p.includes('back') || p.includes('defen')) return 'Defesa';
  if (p.includes('mid')) return 'Médio';
  if (p.includes('wing') || p.includes('forw') || p.includes('striker') || p.includes('attack')) return 'Avançado';
  return p ? 'Staff' : 'Outro';
};

export async function getSquad(force = false) {
  return cached('squad', 24 * 3600e3, async () => {
    const j = await fetchJSON(`${TSDB}/lookup_all_players.php?id=${TEAM_ID}`);
    const list = (j.player || []).map((p) => ({
      name: p.strPlayer, pos: POS_PT(p.strPosition), num: p.strNumber || '',
      nat: p.strNationality || '', img: p.strCutout || p.strThumb || p.strRender || null,
    })).filter((p) => p.pos !== 'Staff' && p.pos !== 'Outro');
    if (list.length < 8) throw new Error('lista incompleta');
    return list;
  }, force);
}

// ---------- notícias ----------
function googleNewsUrl(lang) {
  const f = NEWS_FEEDS[lang] || NEWS_FEEDS.pt;
  return `https://news.google.com/rss/search?q=${encodeURIComponent(f.q)}&hl=${f.hl}&gl=${f.gl}&ceid=${encodeURIComponent(f.ceid)}`;
}

function splitSource(title, fallback) {
  const i = title.lastIndexOf(' - ');
  if (i > 20) return { title: title.slice(0, i), source: title.slice(i + 3) };
  return { title, source: fallback || '' };
}

function stripHtml(s = '') {
  const d = document.createElement('div'); d.innerHTML = s; return (d.textContent || '').trim();
}

async function viaRss2Json(rss) {
  const j = await fetchJSON(`https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(rss)}`);
  if (j.status !== 'ok') throw new Error('rss2json');
  return j.items.map((it) => {
    const { title, source } = splitSource(it.title, it.author);
    return { title, source, link: it.link, date: it.pubDate ? new Date(it.pubDate.replace(' ', 'T') + 'Z').toISOString() : null, img: it.thumbnail || (it.enclosure && it.enclosure.link) || null };
  });
}

async function viaAllOrigins(rss) {
  const ctrl = new AbortController(); setTimeout(() => ctrl.abort(), 12000);
  const r = await fetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(rss)}`, { signal: ctrl.signal });
  if (!r.ok) throw new Error('allorigins');
  const xml = new DOMParser().parseFromString(await r.text(), 'text/xml');
  const items = [...xml.querySelectorAll('item')];
  if (!items.length) throw new Error('rss vazio');
  return items.map((it) => {
    const t = it.querySelector('title')?.textContent || '';
    const { title, source } = splitSource(t, it.querySelector('source')?.textContent);
    const pd = it.querySelector('pubDate')?.textContent;
    return { title: stripHtml(title), source, link: it.querySelector('link')?.textContent, date: pd ? new Date(pd).toISOString() : null, img: null };
  });
}

export async function getNews(lang = 'pt', force = false) {
  return cached('news:' + lang, 15 * 60e3, async () => {
    const rss = googleNewsUrl(lang);
    let items;
    try { items = await viaRss2Json(rss); } catch { items = await viaAllOrigins(rss); }
    return items.filter((i) => i.title && i.link).slice(0, 40);
  }, force);
}
