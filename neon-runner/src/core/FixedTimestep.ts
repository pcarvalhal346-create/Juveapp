/**
 * Acumulador de passo fixo. `advance` devolve quantos passos correr; `alpha` é a fração
 * restante usada para interpolar a renderização entre o estado anterior e o atual.
 */
export class FixedTimestep {
  private accumulator = 0;
  /** Passos descartados por excesso (útil para diagnóstico em dispositivos lentos). */
  droppedTime = 0;

  constructor(
    readonly dt: number,
    readonly maxSteps: number,
    readonly maxFrameTime: number,
  ) {}

  /** Adiciona tempo real e devolve o número de passos de simulação a executar. */
  advance(frameTime: number): number {
    const t = Math.min(Math.max(frameTime, 0), this.maxFrameTime);
    this.accumulator += t;
    let steps = Math.floor(this.accumulator / this.dt + 1e-9);
    if (steps > this.maxSteps) {
      this.droppedTime += (steps - this.maxSteps) * this.dt;
      steps = this.maxSteps;
      this.accumulator = this.dt * steps + (this.accumulator % this.dt);
    }
    this.accumulator -= steps * this.dt;
    if (this.accumulator < 0) this.accumulator = 0;
    return steps;
  }

  get alpha(): number {
    return this.accumulator / this.dt;
  }

  reset(): void {
    this.accumulator = 0;
    this.droppedTime = 0;
  }
}
