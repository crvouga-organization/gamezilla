export function watchedValue<T>(initial: T) {
  const listeners = new Set<() => void>();
  let value = initial;
  return {
    getSnapshot: (): T => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish(next: T): void {
      value = next;
      for (const listener of listeners) listener();
    },
  };
}
