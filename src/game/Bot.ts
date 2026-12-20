import { BOT } from '../config';
import { makeBody, type Body } from './Physics';

export type BotState = 'hunt' | 'engage';

export interface Bot {
  id: number;
  body: Body;
  yaw: number;
  /** Inclinação da cabeça/arma para o alvo (só visual). */
  pitch: number;
  health: number;
  alive: boolean;
  state: BotState;
  deathT: number;
  /** Tempo seguido com o jogador à vista (tempo de reação antes do primeiro tiro). */
  seeT: number;
  canSee: boolean;
  losT: number;
  burst: number;
  fireT: number;
  strafe: number;
  strafeT: number;
  jumpCd: number;
  /** Último sítio onde viu o jogador. */
  lastX: number;
  lastZ: number;
  /** Animação: distância andada e tempo do último disparo. */
  walk: number;
  shotT: number;
  /** Morreu de tiro na cabeça / explosão (para a animação). */
  headKill: boolean;
  stuckT: number;
  /** Balas no carregador, recarga em curso e atordoamento depois de levar um tiro. */
  mag: number;
  reloadT: number;
  flinch: number;
}

export function makeBot(id: number, x: number, y: number, z: number): Bot {
  return {
    id, body: makeBody(x, y, z, BOT.width, BOT.height), yaw: 0, pitch: 0, health: BOT.health, alive: true, state: 'hunt',
    deathT: 0, seeT: 0, canSee: false, losT: 0, burst: 0, fireT: 0, strafe: 1, strafeT: 0, jumpCd: 0,
    lastX: x, lastZ: z, walk: 0, shotT: 10, headKill: false, stuckT: 0, mag: BOT.mag, reloadT: 0, flinch: 0,
  };
}

/** Caixas de acerto: cabeça (0.5 m) e corpo. */
export function botBoxes(b: Bot): { head: number[]; body: number[] } {
  const { x, y, z } = b.body;
  return {
    head: [x - 0.26, y + 1.38, z - 0.26, x + 0.26, y + 1.86, z + 0.26],
    body: [x - 0.36, y, z - 0.36, x + 0.36, y + 1.38, z + 0.36],
  };
}
