/** Desafio diário: a mesma semente para toda a gente no mesmo dia (data local). */
export function dailyKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Hash FNV-1a de 32 bits da chave do dia; nunca 0. */
export function dailySeed(key = dailyKey()): number {
  let h = 0x811c9dc5;
  const s = `neon-daily:${key}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h || 1;
}

/** Semente aleatória para partidas normais. */
export function randomSeed(): number {
  return ((Math.random() * 0xfffffffe) >>> 0) + 1;
}
