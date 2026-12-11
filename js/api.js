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

/** Emblema da equipa (para identificar a Juventus nas listas de jogos, como as outras equipas). */
export async function getTeamBadge(id = TEAM_ID) {
  const r = await cached('badge:' + id, 7 * 86400e3, async () => {
    const j = await fetchJSON(`${TSDB}/lookupteam.php?id=${id}`);
    const t = j.teams && j.teams[0];
    if (!t || !(t.strBadge || t.strTeamBadge)) throw new Error('sem emblema');
    return t.strBadge || t.strTeamBadge;
  });
  return r.data;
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
      id: p.idPlayer, name: p.strPlayer, pos: POS_PT(p.strPosition), posEn: p.strPosition || '', num: p.strNumber || '',
      nat: p.strNationality || '', img: p.strCutout || p.strThumb || p.strRender || null,
      photo: p.strThumb || p.strCutout || null, born: p.dateBorn || '', birthPlace: p.strBirthLocation || '',
      height: p.strHeight || '', weight: p.strWeight || '', foot: p.strSide || '',
      desc: (p.strDescriptionPT || p.strDescriptionEN || '').slice(0, 1800),
    })).filter((p) => p.pos !== 'Staff' && p.pos !== 'Outro');
    if (list.length < 8) throw new Error('lista incompleta');
    return list;
  }, force);
}

// ---------- notícias ----------
function googleNewsUrl(f) {
  return `https://news.google.com/rss/search?q=${encodeURIComponent(f.q)}&hl=${f.hl}&gl=${f.gl}&ceid=${encodeURIComponent(f.ceid)}`;
}

function splitSource(title, fallback) {
  const i = title.lastIndexOf(' - ');
  if (i > 20) return { title: title.slice(0, i), source: title.slice(i + 3) };
  return { title, source: fallback || '' };
}

function htmlText(s = '') {
  const d = new DOMParser().parseFromString(s, 'text/html');
  return (d.body.textContent || '').replace(/\s+/g, ' ').trim();
}
function firstImg(s = '') {
  const m = /<img[^>]+src=["']([^"']+)["']/i.exec(s);
  return m ? m[1] : null;
}
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

async function viaRss2Json(rss, sourceName) {
  const j = await fetchJSON(`https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(rss)}`);
  if (j.status !== 'ok') throw new Error('rss2json');
  const feedTitle = sourceName || (j.feed && j.feed.title) || '';
  return j.items.map((it) => {
    const { title, source } = splitSource(htmlText(it.title), sourceName || feedTitle);
    const img = it.thumbnail || (it.enclosure && (it.enclosure.link || it.enclosure.url)) || firstImg(it.content) || firstImg(it.description);
    let excerpt = htmlText(it.description || it.content || '');
    if (excerpt.startsWith(title.slice(0, 30))) excerpt = '';
    return {
      title, source: source || hostOf(it.link), link: it.link,
      date: it.pubDate ? new Date(it.pubDate.replace(' ', 'T') + 'Z').toISOString() : null,
      img: img && /^https?:/.test(img) ? img : null, excerpt: excerpt.slice(0, 600),
    };
  });
}

async function viaAllOrigins(rss, sourceName) {
  const ctrl = new AbortController(); setTimeout(() => ctrl.abort(), 12000);
  const r = await fetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(rss)}`, { signal: ctrl.signal });
  if (!r.ok) throw new Error('allorigins');
  const xml = new DOMParser().parseFromString(await r.text(), 'text/xml');
  const items = [...xml.querySelectorAll('item')];
  if (!items.length) throw new Error('rss vazio');
  return items.map((it) => {
    const t = it.querySelector('title')?.textContent || '';
    const { title, source } = splitSource(htmlText(t), it.querySelector('source')?.textContent || sourceName);
    const pd = it.querySelector('pubDate')?.textContent;
    const desc = it.querySelector('description')?.textContent || '';
    const media = it.getElementsByTagName('media:content')[0] || it.getElementsByTagName('media:thumbnail')[0] || it.querySelector('enclosure');
    const link = it.querySelector('link')?.textContent;
    let excerpt = htmlText(desc); if (excerpt.startsWith(title.slice(0, 30))) excerpt = '';
    return { title, source: source || hostOf(link), link, date: pd ? new Date(pd).toISOString() : null, img: (media && (media.getAttribute('url'))) || firstImg(desc), excerpt: excerpt.slice(0, 600) };
  });
}

async function readFeed(src) {
  const url = src.type === 'gnews' ? googleNewsUrl(src) : src.url;
  try { return await viaRss2Json(url, src.name); } catch { return viaAllOrigins(url, src.name); }
}

export async function getNews(lang = 'pt', force = false) {
  const feed = NEWS_FEEDS[lang] || NEWS_FEEDS.pt;
  return cached('news2:' + lang, 15 * 60e3, async () => {
    const res = await Promise.allSettled(feed.sources.map(readFeed));
    const items = res.filter((r) => r.status === 'fulfilled').flatMap((r) => r.value);
    if (!items.length) throw new Error('sem notícias');
    const seen = new Set();
    return items.filter((i) => i.title && i.link && !seen.has(i.title.toLowerCase()) && seen.add(i.title.toLowerCase()))
      .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0)).slice(0, 50);
  }, force);
}

// ---------- vídeos (canal oficial do clube no YouTube, via RSS público) ----------
const YT_CHANNEL = 'UCLzKhsxrExAC6yAdtZ-BOWw';
export async function getVideos(force = false) {
  return cached('videos', 30 * 60e3, async () => {
    const rss = `https://www.youtube.com/feeds/videos.xml?channel_id=${YT_CHANNEL}`;
    let items;
    try {
      const j = await fetchJSON(`https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(rss)}`);
      if (j.status !== 'ok') throw new Error('rss2json');
      items = j.items.map((it) => ({ link: it.link, title: it.title, date: it.pubDate ? new Date(it.pubDate.replace(' ', 'T') + 'Z').toISOString() : null }));
    } catch {
      const r = await fetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(rss)}`);
      const xml = new DOMParser().parseFromString(await r.text(), 'text/xml');
      items = [...xml.getElementsByTagName('entry')].map((e) => ({
        link: e.querySelector('link')?.getAttribute('href'), title: e.querySelector('title')?.textContent,
        date: e.querySelector('published')?.textContent,
      }));
    }
    const out = items.map((v) => {
      const m = /(?:v=|shorts\/|youtu\.be\/)([\w-]{11})/.exec(v.link || '');
      return m ? { id: m[1], title: v.title, date: v.date, thumb: `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg`, short: /shorts\//.test(v.link) } : null;
    }).filter(Boolean);
    if (!out.length) throw new Error('sem vídeos');
    return out;
  }, force);
}
