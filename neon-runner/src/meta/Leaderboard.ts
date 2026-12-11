/** Recordes: top 10 local (sempre) + tabela online partilhada quando o jogo corre como artefacto Claude. */
export interface LocalEntry {
  score: number;
  distance: number;
  date: string; // AAAA-MM-DD
  daily: boolean;
}

export const LOCAL_MAX = 10;

/** Insere ordenado por pontuação; devolve a posição (0-based) ou -1 se não entrou. */
export function insertLocal(list: LocalEntry[], e: LocalEntry): number {
  let i = 0;
  while (i < list.length && list[i].score >= e.score) i++;
  if (i >= LOCAL_MAX) return -1;
  list.splice(i, 0, e);
  if (list.length > LOCAL_MAX) list.length = LOCAL_MAX;
  return i;
}

export interface OnlineEntry {
  id: string;
  name: string;
  best: number;
  distance: number;
  dailyKey: string;
  dailyBest: number;
  me: boolean;
}

export interface OnlineDoc {
  best: number;
  distance: number;
  dailyKey: string;
  dailyBest: number;
  at: number;
}

/** Junta o recorde guardado online com uma partida nova (só sobe, nunca desce). */
export function mergeOnline(prev: Partial<OnlineDoc> | null, run: { score: number; distance: number; dailyKey: string | null }): OnlineDoc {
  const best = Math.max(num(prev?.best), Math.floor(run.score));
  const distance = Math.max(num(prev?.distance), Math.floor(run.distance));
  let dailyKey = typeof prev?.dailyKey === 'string' ? prev.dailyKey : '';
  let dailyBest = num(prev?.dailyBest);
  if (run.dailyKey) {
    if (dailyKey !== run.dailyKey) { dailyKey = run.dailyKey; dailyBest = 0; }
    dailyBest = Math.max(dailyBest, Math.floor(run.score));
  }
  return { best, distance, dailyKey, dailyBest, at: Date.now() };
}

/** Ordena as entradas para a vista geral ou a do desafio de um dia. */
export function rankOnline(entries: OnlineEntry[], mode: 'all' | 'daily', key: string, limit = 20): OnlineEntry[] {
  const list = mode === 'all'
    ? entries.filter((e) => e.best > 0).sort((a, b) => b.best - a.best)
    : entries.filter((e) => e.dailyKey === key && e.dailyBest > 0).sort((a, b) => b.dailyBest - a.dailyBest);
  return list.slice(0, limit);
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
}

/* ---------------- adaptador do runtime de artefactos (db + user) ---------------- */

interface Snap { id?: string; exists?: boolean; data(): unknown; metadata?: { fromCache?: boolean } }
interface DbNs {
  doc(path: string): { get(): Promise<Snap>; set(v: unknown): Promise<unknown> };
  collection(path: string): { limit(n: number): { get(): Promise<{ docs: Snap[] }> }; get(): Promise<{ docs: Snap[] }> };
}
interface UserNs {
  id(): Promise<string>;
  profiles(ids: string[]): Promise<Record<string, { name?: string }>>;
}
interface ClaudeRuntime { use(name: string): Promise<unknown> }

const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> =>
  new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('timeout')), ms);
    p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); });
  });

/**
 * Tabela online. Só fica disponível quando `window.claude.use('db')` e `use('user')` resolvem
 * (o jogo está a correr como artefacto com sessão iniciada). Cada jogador escreve só o seu
 * documento `scores/<id>`; os nomes vêm de `user.profiles`, nunca são guardados.
 */
export class OnlineLeaderboard {
  private db: DbNs | null = null;
  private user: UserNs | null = null;
  private myId: string | null = null;
  private ready: Promise<boolean> | null = null;

  /** Resolve true quando há tabela online. Nunca rejeita. */
  init(): Promise<boolean> {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      try {
        const rt = (globalThis as unknown as { claude?: ClaudeRuntime }).claude;
        if (!rt || typeof rt.use !== 'function') return false;
        const [db, user] = await withTimeout(Promise.all([rt.use('db'), rt.use('user')]), 20000);
        if (!db || !user) return false;
        this.db = db as DbNs;
        this.user = user as UserNs;
        this.myId = await withTimeout(this.user.id(), 10000);
        return !!this.myId;
      } catch {
        return false;
      }
    })();
    return this.ready;
  }

  get available(): boolean {
    return !!(this.db && this.myId);
  }

  async submit(run: { score: number; distance: number; dailyKey: string | null }): Promise<boolean> {
    if (!(await this.init()) || !this.db || !this.myId) return false;
    try {
      const ref = this.db.doc(`scores/${this.myId}`);
      const snap = await withTimeout(ref.get(), 10000);
      if (snap.metadata?.fromCache) return false; // não sobrescrever com dados possivelmente antigos
      const prev = snap.exists ? (snap.data() as Partial<OnlineDoc>) : null;
      const next = mergeOnline(prev, run);
      if (prev && prev.best === next.best && prev.distance === next.distance && prev.dailyKey === next.dailyKey && prev.dailyBest === next.dailyBest) return true;
      await withTimeout(ref.set(next), 10000);
      return true;
    } catch {
      return false;
    }
  }

  async fetch(): Promise<OnlineEntry[] | null> {
    if (!(await this.init()) || !this.db || !this.user) return null;
    try {
      const res = await withTimeout(this.db.collection('scores').limit(300).get(), 10000);
      const rows = res.docs.map((d) => ({ id: d.id ?? '', doc: (d.data() ?? {}) as Partial<OnlineDoc> })).filter((r) => r.id);
      const profiles = await withTimeout(this.user.profiles(rows.map((r) => r.id)), 10000).catch(() => ({} as Record<string, { name?: string }>));
      return rows.map((r) => ({
        id: r.id,
        name: profiles[r.id]?.name || 'Runner',
        best: num(r.doc.best),
        distance: num(r.doc.distance),
        dailyKey: typeof r.doc.dailyKey === 'string' ? r.doc.dailyKey : '',
        dailyBest: num(r.doc.dailyBest),
        me: r.id === this.myId,
      }));
    } catch {
      return null;
    }
  }
}
