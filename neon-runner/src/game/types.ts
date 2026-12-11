/** Intenções do jogador para um passo de simulação. */
export interface InputFrame {
  jumpPressed: boolean;
  jumpHeld: boolean;
  slidePressed: boolean;
  slideHeld: boolean;
  dashPressed: boolean;
}

export const emptyInput = (): InputFrame => ({
  jumpPressed: false,
  jumpHeld: false,
  slidePressed: false,
  slideHeld: false,
  dashPressed: false,
});

export type DeathReason = 'fall' | 'wall' | 'barrier' | 'laser' | 'drone';

export interface PlayerState {
  /** Centro horizontal. */
  x: number;
  /** Base (pés). */
  y: number;
  vx: number;
  vy: number;
  prevX: number;
  prevY: number;
  /** Altura atual da caixa de colisão (muda com o slide). */
  height: number;
  grounded: boolean;
  justLanded: boolean;
  /** Saltos usados desde o último contacto com o chão (0, 1 ou 2). */
  jumpsUsed: number;
  coyote: number;
  jumpBuffer: number;
  /** O botão do salto em curso continua premido (para o corte de salto variável). */
  jumpHeld: boolean;
  sliding: boolean;
  slideTimer: number;
  /** Slide pedido no ar: queda rápida e slide ao aterrar. */
  slideQueued: boolean;
  dashing: boolean;
  dashTimer: number;
  dashCooldown: number;
  invulnerable: number;
  alive: boolean;
  deathReason: DeathReason | null;
  airTime: number;
  /** A correr numa parede (wall-run). */
  wallRunning: boolean;
  /** Plataforma onde está apoiado (id), ou 0. */
  groundId: number;
}

export type PlatformKind = 'solid' | 'crumble';

export interface Platform {
  x0: number;
  x1: number;
  top: number;
  id: number;
  kind: PlatformKind;
  /** Topo original (as plataformas que desabam descem a partir daqui). */
  baseTop: number;
  /** Momento (tempo de simulação) em que foi pisada; -1 se nunca. */
  triggerAt: number;
}

/** Painel de wall-run: zona [x0, x1] × [y0, y1] (pés do jogador). */
export interface WallZone {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  id: number;
}

export type PowerUpKind = 'magnet' | 'shield' | 'double';

export interface PowerUp {
  kind: PowerUpKind;
  x: number;
  y: number;
  taken: boolean;
  id: number;
}

export type HazardKind = 'barrier' | 'laser' | 'drone';

export interface Hazard {
  kind: HazardKind;
  /** Centro horizontal. */
  x: number;
  /** Base da caixa de colisão (para drones, a base sem oscilação). */
  y: number;
  w: number;
  h: number;
  /** Base atual (drones oscilam). */
  curY: number;
  phase: number;
  /** Drones-patrulha: amplitude do movimento vertical (0 = só oscila). */
  amp: number;
  alive: boolean;
  id: number;
}

export interface Credit {
  x: number;
  y: number;
  collected: boolean;
  id: number;
}

/** Eventos emitidos pela simulação e consumidos por áudio, partículas, câmara e UI. */
export interface GameEvents extends Record<string, unknown> {
  jump: { x: number; y: number };
  doubleJump: { x: number; y: number };
  land: { x: number; y: number; impact: number };
  slide: { x: number; y: number };
  dash: { x: number; y: number };
  dashReady: { x: number; y: number };
  credit: { x: number; y: number; multiplier: number; points: number };
  droneDestroyed: { x: number; y: number };
  death: { x: number; y: number; reason: DeathReason };
  milestone: { distance: number };
  powerUp: { x: number; y: number; kind: PowerUpKind };
  shieldBreak: { x: number; y: number };
  wallRun: { x: number; y: number };
  crumble: { x: number; y: number };
}
