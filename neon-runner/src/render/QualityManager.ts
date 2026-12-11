import type { QualitySetting } from '../save/SaveManager';

export type QualityTier = 'high' | 'medium' | 'low';

export interface QualityProfile {
  tier: QualityTier;
  maxPixelRatio: number;
  bloom: boolean;
  bloomResolution: number;
  rain: boolean;
  details: boolean;
  particleDensity: number;
}

export const PROFILES: Record<QualityTier, QualityProfile> = {
  high: { tier: 'high', maxPixelRatio: 2, bloom: true, bloomResolution: 0.5, rain: true, details: true, particleDensity: 1 },
  medium: { tier: 'medium', maxPixelRatio: 1.5, bloom: true, bloomResolution: 0.35, rain: true, details: true, particleDensity: 0.7 },
  low: { tier: 'low', maxPixelRatio: 1, bloom: false, bloomResolution: 0, rain: false, details: false, particleDensity: 0.45 },
};

const ORDER: QualityTier[] = ['low', 'medium', 'high'];

/**
 * Qualidade adaptativa: mede o tempo médio de frame em janelas de ~2 s.
 * Abaixo de ~50 FPS desce um nível; com folga sustentada (≥ 58 FPS durante 8 s) sobe, no máximo
 * duas vezes por sessão para não oscilar. Em modo manual não mexe em nada.
 */
export class QualityManager {
  tier: QualityTier;
  private mode: QualitySetting;
  private acc = 0;
  private frames = 0;
  private goodTime = 0;
  private upgrades = 0;
  private cooldown = 0;
  fps = 60;

  constructor(mode: QualitySetting, private readonly onChange: (p: QualityProfile) => void, initialAuto: QualityTier = 'medium') {
    this.mode = mode;
    this.tier = mode === 'auto' ? initialAuto : mode;
  }

  static guessTier(): QualityTier {
    if (typeof navigator === 'undefined') return 'medium';
    const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1;
    const cores = navigator.hardwareConcurrency ?? 4;
    if (!mobile && cores >= 4) return 'high';
    if (cores <= 4) return 'low';
    return 'medium';
  }

  get profile(): QualityProfile {
    return PROFILES[this.tier];
  }

  setMode(mode: QualitySetting): void {
    this.mode = mode;
    if (mode !== 'auto') this.apply(mode);
    this.upgrades = 0;
    this.goodTime = 0;
  }

  private apply(t: QualityTier): void {
    if (t === this.tier) return;
    this.tier = t;
    this.cooldown = 2.5;
    this.acc = 0;
    this.frames = 0;
    this.onChange(PROFILES[t]);
  }

  /** Regista um frame (segundos). Devolve true se a qualidade mudou. */
  sample(dt: number): boolean {
    if (dt <= 0 || dt > 0.5) return false; // pausas não contam
    this.acc += dt;
    this.frames++;
    if (this.acc < 2) return false;
    const avg = this.acc / this.frames;
    this.fps = 1 / avg;
    const windowTime = this.acc;
    this.acc = 0;
    this.frames = 0;
    if (this.mode !== 'auto') return false;
    if (this.cooldown > 0) {
      this.cooldown -= windowTime;
      return false;
    }
    const idx = ORDER.indexOf(this.tier);
    if (this.fps < 50 && idx > 0) {
      this.goodTime = 0;
      this.apply(ORDER[idx - 1]);
      return true;
    }
    if (this.fps >= 58) {
      this.goodTime += windowTime;
      if (this.goodTime >= 8 && idx < ORDER.length - 1 && this.upgrades < 2) {
        this.goodTime = 0;
        this.upgrades++;
        this.apply(ORDER[idx + 1]);
        return true;
      }
    } else {
      this.goodTime = 0;
    }
    return false;
  }
}
