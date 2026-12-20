/** Todas as constantes afináveis do jogo num só sítio. */
export const SIM = { dt: 1 / 60, maxSteps: 6 };

export const WORLD = { sizeX: 128, sizeZ: 128, height: 40, chunk: 16, ground: 4 };

export const PLAYER = {
  width: 0.6,
  height: 1.8,
  crouchHeight: 1.35,
  eye: 1.62,
  crouchEye: 1.2,
  walk: 4.6,
  sprint: 7.0,
  crouch: 2.4,
  ads: 2.9,
  accel: 60,
  airAccel: 14,
  friction: 12,
  gravity: 26,
  jump: 8.4,
  maxHealth: 100,
  regenDelay: 4,
  regenRate: 40,
};

export const BOT = {
  width: 0.6,
  height: 1.8,
  eye: 1.6,
  speed: 3.6,
  health: 100,
  sight: 46,
  reaction: [0.55, 0.25] as const,
  burstGap: [0.9, 0.45] as const,
  damage: [9, 15] as const,
  repath: 0.6,
  /** Tiros por carregador e tempo de recarga: janelas para contra-atacar. */
  mag: 24,
  reload: 2.4,
  /** Quantos podem disparar ao mesmo tempo (diretor de combate), da vaga 1 à dificuldade máxima. */
  maxShooters: [2, 4] as const,
  /** Tempo sem disparar depois de levar um tiro. */
  flinch: 0.35,
};

export const WAVES = { baseCount: 4, perWave: 2, maxAlive: [4, 9] as const, spawnMinDist: 26, breather: 6 };

/** Mira da sniper: oscilação e suster a respiração (Shift em mira). */
export const SCOPE = { sway: 0.011, breath: 3, breathRecover: 2.5 };

export const GRENADE = { fuse: 2.4, radius: 3.6, damage: 200, throwSpeed: 16, gravity: 22, perWave: 1, start: 2, max: 4 };

export const SCORE = { kill: 100, headshot: 50, waveBase: 250, explosiveKill: 50 };
