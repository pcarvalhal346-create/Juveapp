/** Input de um passo de simulação (o olhar é aplicado diretamente ao yaw/pitch, por frame). */
export interface InputFrame {
  /** Movimento local: x = direita, z = frente, entre -1 e 1. */
  moveX: number;
  moveZ: number;
  jump: boolean;
  crouch: boolean;
  sprint: boolean;
  fire: boolean;
  firePressed: boolean;
  ads: boolean;
  reload: boolean;
  grenade: boolean;
  /** Índice da arma pedida (-1 = nenhuma), ou +1/-1 para a seguinte/anterior. */
  weapon: number;
  cycle: number;
}

export const emptyInput = (): InputFrame => ({
  moveX: 0, moveZ: 0, jump: false, crouch: false, sprint: false, fire: false, firePressed: false,
  ads: false, reload: false, grenade: false, weapon: -1, cycle: 0,
});

export type V3 = { x: number; y: number; z: number };

export interface GameEvents {
  shot: { weapon: string; from: V3; to: V3; hit: 'bot' | 'block' | 'none'; block: number; normal: V3 };
  hitmarker: { head: boolean; kill: boolean };
  kill: { botId: number; head: boolean; weapon: string; points: number; explosive: boolean; at: V3 };
  damage: { amount: number; fromX: number; fromZ: number; health: number };
  botShot: { botId: number; from: V3; to: V3; hitPlayer: boolean };
  reload: { weapon: string };
  reloaded: { weapon: string };
  empty: { weapon: string };
  switch: { weapon: string };
  grenadeThrow: { at: V3 };
  explosion: { at: V3; radius: number };
  blockBroken: { x: number; y: number; z: number; id: number };
  waveStart: { wave: number; enemies: number };
  waveClear: { wave: number; bonus: number };
  pickup: { ammo: number; at: V3 };
  jump: Record<string, never>;
  mantle: Record<string, never>;
  botReload: { botId: number };
  land: { speed: number };
  step: { sprint: boolean };
  death: { killer: number };
  score: { points: number; reason: string };
}
