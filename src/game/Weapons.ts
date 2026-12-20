/** Armas fictícias. Os números seguem a lógica habitual dos FPS militares (cadência, recuo, dispersão). */
export interface WeaponDef {
  id: string;
  name: string;
  kind: 'rifle' | 'shotgun' | 'sniper' | 'pistol';
  auto: boolean;
  /** Disparos por minuto. */
  rpm: number;
  damage: number;
  headMult: number;
  pellets: number;
  /** Alcance sem perda de dano / alcance a partir do qual o dano é mínimo (60%). */
  falloff: [number, number];
  mag: number;
  reserve: number;
  reload: number;
  /** Dispersão (radianos) à anca, em mira e extra a mexer. */
  hipSpread: number;
  adsSpread: number;
  moveSpread: number;
  /** Recuo: subida da mira por tiro e desvio lateral máximo (radianos). */
  recoilUp: number;
  recoilSide: number;
  /** Ampliação da mira (fator do FOV) e tempo para fazer mira. */
  zoom: number;
  adsTime: number;
  /** Dano aos blocos por projétil. */
  blockDamage: number;
  range: number;
}

export const WEAPONS: readonly WeaponDef[] = [
  {
    id: 'ar', name: 'VK-7 Vanguard', kind: 'rifle', auto: true, rpm: 640, damage: 26, headMult: 1.9, pellets: 1,
    falloff: [28, 60], mag: 30, reserve: 150, reload: 2.1, hipSpread: 0.04, adsSpread: 0.004, moveSpread: 0.03,
    recoilUp: 0.011, recoilSide: 0.006, zoom: 1.35, adsTime: 0.22, blockDamage: 14, range: 140,
  },
  {
    id: 'shotgun', name: 'KS-12 Breacher', kind: 'shotgun', auto: false, rpm: 75, damage: 15, headMult: 1.4, pellets: 9,
    falloff: [8, 20], mag: 6, reserve: 30, reload: 2.6, hipSpread: 0.075, adsSpread: 0.055, moveSpread: 0.01,
    recoilUp: 0.06, recoilSide: 0.015, zoom: 1.15, adsTime: 0.2, blockDamage: 18, range: 45,
  },
  {
    id: 'sniper', name: 'LR-50 Longshot', kind: 'sniper', auto: false, rpm: 48, damage: 110, headMult: 2.5, pellets: 1,
    falloff: [200, 300], mag: 5, reserve: 25, reload: 3.0, hipSpread: 0.09, adsSpread: 0.0, moveSpread: 0.06,
    recoilUp: 0.085, recoilSide: 0.01, zoom: 4, adsTime: 0.34, blockDamage: 60, range: 220,
  },
  {
    id: 'pistol', name: 'P-9 Sidearm', kind: 'pistol', auto: false, rpm: 420, damage: 30, headMult: 1.8, pellets: 1,
    falloff: [15, 40], mag: 12, reserve: 60, reload: 1.4, hipSpread: 0.03, adsSpread: 0.006, moveSpread: 0.015,
    recoilUp: 0.025, recoilSide: 0.008, zoom: 1.25, adsTime: 0.14, blockDamage: 10, range: 90,
  },
];

export interface WeaponState {
  def: WeaponDef;
  ammo: number;
  reserve: number;
  /** Tempo até poder disparar outra vez. */
  cooldown: number;
  /** Tempo de recarga restante (0 = não está a recarregar). */
  reloading: number;
}

export const newWeaponState = (def: WeaponDef): WeaponState => ({ def, ammo: def.mag, reserve: def.reserve, cooldown: 0, reloading: 0 });

/** Dano com perda pela distância (100% até falloff[0], 60% a partir de falloff[1]). */
export function damageAt(def: WeaponDef, dist: number, head: boolean): number {
  const [a, b] = def.falloff;
  const k = dist <= a ? 1 : dist >= b ? 0.6 : 1 - 0.4 * ((dist - a) / (b - a));
  return def.damage * k * (head ? def.headMult : 1);
}

/** Pode disparar? (tem balas, não recarrega, sem cooldown) */
export const canFire = (s: WeaponState): boolean => s.ammo > 0 && s.reloading <= 0 && s.cooldown <= 0;

export function startReload(s: WeaponState): boolean {
  if (s.reloading > 0 || s.ammo >= s.def.mag || s.reserve <= 0) return false;
  s.reloading = s.def.reload;
  return true;
}

/** Avança temporizadores. Devolve true no passo em que uma recarga termina. */
export function tickWeapon(s: WeaponState, dt: number): boolean {
  if (s.cooldown > 0) s.cooldown = Math.max(0, s.cooldown - dt);
  if (s.reloading > 0) {
    s.reloading -= dt;
    if (s.reloading <= 0) {
      s.reloading = 0;
      const take = Math.min(s.def.mag - s.ammo, s.reserve);
      s.ammo += take;
      s.reserve -= take;
      return true;
    }
  }
  return false;
}

/** Gasta uma bala e arma o cooldown. */
export function consumeShot(s: WeaponState): void {
  s.ammo--;
  s.cooldown = 60 / s.def.rpm;
}

/** Dispersão efetiva: mistura anca→mira pela fração de mira, mais o movimento. */
export function spreadFor(def: WeaponDef, adsFrac: number, moving: number, airborne: boolean, crouched: boolean): number {
  let s = def.hipSpread + (def.adsSpread - def.hipSpread) * adsFrac;
  s += def.moveSpread * moving * (1 - adsFrac * 0.6);
  if (airborne) s += 0.05;
  if (crouched) s *= 0.8;
  return s;
}
