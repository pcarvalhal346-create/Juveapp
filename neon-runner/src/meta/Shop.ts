/** Cosméticos compráveis com créditos. As cores alimentam o modelo procedural do corredor. */
export type ItemKind = 'suit' | 'trail';

export interface SuitColors {
  body: string;
  accent: string;
  visor: string;
  scarf: string;
}

export interface ShopItem {
  id: string;
  kind: ItemKind;
  name: string;
  price: number;
  suit?: SuitColors;
  trail?: string;
}

export const SHOP_ITEMS: readonly ShopItem[] = [
  { id: 'suit-runner', kind: 'suit', name: 'Runner', price: 0, suit: { body: '#1a1f3a', accent: '#00f0ff', visor: '#ff2bd6', scarf: '#ff2bd6' } },
  { id: 'suit-sunset', kind: 'suit', name: 'Sunset', price: 300, suit: { body: '#2a1430', accent: '#ff8a00', visor: '#ffe14d', scarf: '#ff3d6e' } },
  { id: 'suit-toxic', kind: 'suit', name: 'Tóxico', price: 600, suit: { body: '#0f2a1c', accent: '#39ff14', visor: '#d4ff00', scarf: '#00ffa3' } },
  { id: 'suit-ghost', kind: 'suit', name: 'Espectro', price: 1000, suit: { body: '#e8ecff', accent: '#8a7dff', visor: '#00f0ff', scarf: '#ffffff' } },
  { id: 'suit-ronin', kind: 'suit', name: 'Ronin', price: 1600, suit: { body: '#121212', accent: '#ff1744', visor: '#ff1744', scarf: '#ff1744' } },
  { id: 'suit-gold', kind: 'suit', name: 'Ouro', price: 2500, suit: { body: '#3a2a08', accent: '#ffd54a', visor: '#fff3b0', scarf: '#ffb300' } },
  { id: 'trail-cyan', kind: 'trail', name: 'Ciano', price: 0, trail: '#00f0ff' },
  { id: 'trail-magenta', kind: 'trail', name: 'Magenta', price: 200, trail: '#ff2bd6' },
  { id: 'trail-lime', kind: 'trail', name: 'Lima', price: 400, trail: '#b6ff00' },
  { id: 'trail-amber', kind: 'trail', name: 'Âmbar', price: 700, trail: '#ffb300' },
  { id: 'trail-white', kind: 'trail', name: 'Plasma', price: 1200, trail: '#ffffff' },
];

export const DEFAULT_EQUIPPED = { suit: 'suit-runner', trail: 'trail-cyan' } as const;
export const DEFAULT_OWNED: readonly string[] = SHOP_ITEMS.filter((i) => i.price === 0).map((i) => i.id);

export const itemById = (id: string): ShopItem | undefined => SHOP_ITEMS.find((i) => i.id === id);

export interface Wardrobe {
  wallet: number;
  owned: string[];
  equipped: { suit: string; trail: string };
}

export type BuyResult = 'ok' | 'owned' | 'funds' | 'unknown';

export function buy(w: Wardrobe, id: string): BuyResult {
  const item = itemById(id);
  if (!item) return 'unknown';
  if (w.owned.includes(id)) return 'owned';
  if (w.wallet < item.price) return 'funds';
  w.wallet -= item.price;
  w.owned.push(id);
  w.equipped[item.kind] = id;
  return 'ok';
}

export function equip(w: Wardrobe, id: string): boolean {
  const item = itemById(id);
  if (!item || !w.owned.includes(id)) return false;
  w.equipped[item.kind] = id;
  return true;
}

export function suitColors(w: Wardrobe): SuitColors {
  return (itemById(w.equipped.suit)?.suit ?? itemById(DEFAULT_EQUIPPED.suit)!.suit)!;
}

export function trailColor(w: Wardrobe): string {
  return (itemById(w.equipped.trail)?.trail ?? itemById(DEFAULT_EQUIPPED.trail)!.trail)!;
}
