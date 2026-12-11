/**
 * Todas as constantes afináveis do jogo. Unidades: metros, segundos, m/s.
 * A lógica de jogo lê daqui; os testes também, para que afinar não parta os testes.
 */
export const SIM = {
  /** Passo fixo da simulação. */
  dt: 1 / 120,
  /** Máximo de passos por frame (evita a "spiral of death" em dispositivos lentos). */
  maxStepsPerFrame: 12,
  /** Frame real mais longo considerado (pausas do browser, separadores em segundo plano). */
  maxFrameTime: 0.1,
} as const;

export const PLAYER = {
  width: 0.7,
  height: 1.7,
  slideHeight: 0.8,
  gravity: 42,
  /** Gravidade extra quando a cair (queda mais "seca", típica de runners). */
  fallGravityMultiplier: 1.25,
  maxFallSpeed: 32,
  jumpVelocity: 14,
  doubleJumpVelocity: 12,
  /** Ao largar o salto enquanto sobe, a velocidade vertical é limitada a este valor. */
  jumpCutVelocity: 5.5,
  coyoteTime: 0.1,
  jumpBufferTime: 0.12,
  slideTime: 0.7,
  slideMaxTime: 1.3,
  fastFallVelocity: 26,
  dashTime: 0.26,
  dashSpeedBonus: 14,
  dashCooldown: 2.4,
  /** Tolerância para subir pequenos degraus sem colisão lateral. */
  stepTolerance: 0.12,
  /** Abaixo desta altura o jogador morre (caiu num precipício). */
  killY: -7,
} as const;

export const SPEED = {
  start: 10,
  max: 23,
  /** Distância característica (m) da curva exponencial de aceleração. */
  rampDistance: 2200,
} as const;

export const DIFFICULTY = {
  /** Distância (m) à qual a dificuldade atinge 1. */
  fullAt: 3200,
  /** Tempo de reação mínimo entre desafios, do início ao máximo de dificuldade. */
  reactTimeStart: 1.0,
  reactTimeEnd: 0.55,
} as const;

export const WORLD = {
  /** Gera até esta distância à frente do jogador. */
  generateAhead: 140,
  /** Recicla entidades que ficaram esta distância para trás. */
  recycleBehind: 30,
  /** Altura mínima/máxima das plataformas (topo). */
  minGroundY: 0,
  maxGroundY: 3.6,
  /** Pista inicial segura. */
  startRunway: 40,
  /** Margens de segurança sobre o alcance simulado. */
  gapSafetySingle: 0.7,
  gapSafetyDouble: 0.62,
  riseSafety: 0.75,
  /** Capacidades das pools (também limitam as InstancedMesh). */
  maxPlatforms: 48,
  maxHazards: 48,
  maxCredits: 160,
  maxPowerUps: 8,
  maxWalls: 8,
} as const;

export const POWERUP = {
  radius: 0.65,
  magnetTime: 8,
  magnetRadius: 5,
  magnetSpeed: 28,
  doubleTime: 10,
  /** Invulnerabilidade depois de o escudo absorver um golpe. */
  shieldGrace: 1.0,
  /** Probabilidade de um power-up num trecho de corrida livre. */
  chanceStart: 0.1,
  chanceEnd: 0.2,
} as const;

/** Wall-run: painéis holográficos sobre precipícios largos onde se pode deslizar pela parede. */
export const WALLRUN = {
  /** Banda vertical (pés do jogador, relativa ao topo de onde se salta). */
  bandBottom: 0.2,
  bandTop: 3.6,
  /** Velocidade máxima de descida enquanto corre na parede. */
  sink: 0.8,
  gravityScale: 0.15,
} as const;

/** Plataformas que desabam pouco depois de serem pisadas. */
export const CRUMBLE = {
  delay: 0.35,
  gravity: 24,
} as const;

/** Drones-patrulha: sobem e descem com grande amplitude. */
export const PATROL = {
  amplitude: 2.0,
  frequency: 2.4,
} as const;

export const HAZARD = {
  barrier: { w: 0.6, h: 0.9 },
  laser: { w: 0.5, bottom: 1.1, top: 7 },
  drone: { w: 0.9, h: 0.6, bob: 0.15 },
} as const;

export const SCORE = {
  perMeter: 1,
  perCredit: 5,
  perDrone: 25,
  creditRadius: 0.55,
  /** Combo: créditos seguidos sem falhar aumentam o multiplicador. */
  comboStep: 15,
  comboMax: 4,
  comboTimeout: 2.5,
} as const;
