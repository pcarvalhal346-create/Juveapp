type Listener<T> = (payload: T) => void;

/** Eventos tipados: liga a simulação ao som, efeitos, HUD e vibração sem dependências diretas. */
export class EventBus<E extends object> {
  private map = new Map<keyof E, Set<Listener<never>>>();

  on<K extends keyof E>(type: K, fn: Listener<E[K]>): () => void {
    let set = this.map.get(type);
    if (!set) this.map.set(type, (set = new Set()));
    set.add(fn as Listener<never>);
    return () => set!.delete(fn as Listener<never>);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const set = this.map.get(type);
    if (set) for (const fn of set) (fn as Listener<E[K]>)(payload);
  }
}
