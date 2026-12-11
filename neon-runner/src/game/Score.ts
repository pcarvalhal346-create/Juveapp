import { SCORE } from '../config';

/** Pontuação: distância + créditos (com multiplicador de combo) + drones destruídos. */
export class Score {
  distance = 0;
  credits = 0;
  drones = 0;
  creditPoints = 0;
  combo = 0;
  maxCombo = 0;
  private comboTimer = 0;

  reset(): void {
    this.distance = 0;
    this.credits = 0;
    this.drones = 0;
    this.creditPoints = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
  }

  get multiplier(): number {
    return Math.min(SCORE.comboMax, 1 + Math.floor(this.combo / SCORE.comboStep));
  }

  get total(): number {
    return Math.floor(this.distance * SCORE.perMeter) + this.creditPoints + this.drones * SCORE.perDrone;
  }

  update(dt: number): void {
    if (this.combo > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }
  }

  /** Regista um crédito e devolve os pontos ganhos. */
  addCredit(bonus = 1): number {
    this.combo++;
    this.comboTimer = SCORE.comboTimeout;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    const pts = SCORE.perCredit * this.multiplier * bonus;
    this.credits++;
    this.creditPoints += pts;
    return pts;
  }

  addDrone(): void {
    this.drones++;
  }
}
