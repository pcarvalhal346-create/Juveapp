/**
 * Fantasma de uma corrida: grava a posição do jogador a 20 Hz (um frame a cada 6 passos de
 * 1/120 s) em 4 bytes por frame — avanço em x (cm), altura y (cm, int16) e estado — e
 * reproduz por interpolação, indexado pelos passos da simulação. Como o mundo é determinístico
 * pela semente, o fantasma só faz sentido na mesma semente (desafio diário, revanche).
 */
export const GHOST_STEP = 6;
export const GHOST_MAX_FRAMES = 12000; // 10 min

export const FLAG_SLIDE = 1;
export const FLAG_GROUND = 2;
export const FLAG_WALL = 4;

export interface GhostFrame {
  x: number;
  y: number;
  flags: number;
}

export class GhostRecorder {
  private bytes = new Uint8Array(GHOST_MAX_FRAMES * 4);
  private frames = 0;
  private x0 = 0;
  private qx = 0; // x quantizado acumulado (cm), para não acumular erro

  reset(x0: number): void {
    this.frames = 0;
    this.x0 = x0;
    this.qx = 0;
  }

  /** Chamar a cada passo de simulação com o número de passos já feitos. */
  sample(step: number, x: number, y: number, flags: number): void {
    if (step % GHOST_STEP !== 0 || this.frames >= GHOST_MAX_FRAMES) return;
    const target = Math.round((x - this.x0) * 100);
    const dx = Math.max(0, Math.min(255, target - this.qx));
    this.qx += dx;
    const yc = Math.max(-32768, Math.min(32767, Math.round(y * 100)));
    const o = this.frames * 4;
    this.bytes[o] = dx;
    this.bytes[o + 1] = yc & 0xff;
    this.bytes[o + 2] = (yc >> 8) & 0xff;
    this.bytes[o + 3] = flags & 0xff;
    this.frames++;
  }

  get length(): number {
    return this.frames;
  }

  /** Serializa em base64 (compacto para localStorage). */
  encode(): string {
    return toBase64(this.bytes.subarray(0, this.frames * 4));
  }
}

export class GhostPlayback {
  private xs: Float32Array;
  private ys: Float32Array;
  private fl: Uint8Array;
  readonly frames: number;

  constructor(data: string, x0 = 0) {
    const b = fromBase64(data);
    const n = Math.floor(b.length / 4);
    this.frames = n;
    this.xs = new Float32Array(n);
    this.ys = new Float32Array(n);
    this.fl = new Uint8Array(n);
    let qx = 0;
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      qx += b[o];
      let yc = b[o + 1] | (b[o + 2] << 8);
      if (yc & 0x8000) yc -= 0x10000;
      this.xs[i] = x0 + qx / 100;
      this.ys[i] = yc / 100;
      this.fl[i] = b[o + 3];
    }
  }

  /** Posição no passo `step` (fracionário permitido). null depois do fim da gravação. */
  at(step: number, out: GhostFrame): GhostFrame | null {
    const f = step / GHOST_STEP;
    if (this.frames === 0 || f < 0 || f > this.frames - 1) return null;
    const i = Math.floor(f);
    const j = Math.min(this.frames - 1, i + 1);
    const t = f - i;
    out.x = this.xs[i] + (this.xs[j] - this.xs[i]) * t;
    out.y = this.ys[i] + (this.ys[j] - this.ys[i]) * t;
    out.flags = this.fl[t < 0.5 ? i : j];
    return out;
  }
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    s += i + 1 < b.length ? B64[(n >> 6) & 63] : '=';
    s += i + 2 < b.length ? B64[n & 63] : '=';
  }
  return s;
}

export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (B64.indexOf(clean[i]) << 18) | (B64.indexOf(clean[i + 1]) << 12) |
      ((B64.indexOf(clean[i + 2] ?? 'A') & 63) << 6) | (B64.indexOf(clean[i + 3] ?? 'A') & 63);
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}
