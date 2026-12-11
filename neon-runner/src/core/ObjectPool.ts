/**
 * Pool de objetos de capacidade fixa. Os objetos ativos ficam num array denso
 * (`active`) para iteração rápida; libertar troca com o último (O(1)).
 */
export class ObjectPool<T> {
  readonly active: T[] = [];
  private free: T[] = [];

  constructor(
    factory: () => T,
    readonly capacity: number,
    private readonly resetFn?: (item: T) => void,
  ) {
    for (let i = 0; i < capacity; i++) this.free.push(factory());
  }

  /** Obtém um objeto livre ou `null` se a pool estiver cheia (nunca cresce: memória previsível). */
  acquire(): T | null {
    const item = this.free.pop();
    if (item === undefined) return null;
    this.active.push(item);
    return item;
  }

  release(item: T): void {
    const i = this.active.indexOf(item);
    if (i < 0) return;
    this.releaseAt(i);
  }

  /** Liberta pelo índice no array ativo. Ao iterar, percorra de trás para a frente. */
  releaseAt(index: number): void {
    const item = this.active[index];
    const last = this.active.pop()!;
    if (index < this.active.length) this.active[index] = last;
    this.resetFn?.(item);
    this.free.push(item);
  }

  releaseAll(): void {
    while (this.active.length) this.releaseAt(this.active.length - 1);
  }

  get size(): number {
    return this.active.length;
  }

  get available(): number {
    return this.free.length;
  }
}
