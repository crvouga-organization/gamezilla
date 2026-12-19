import { flush } from 'solid-js';

export function dailyVisibility() {
  const listeners = new Set<() => void>();
  let visible = true;
  return {
    isVisible: () => visible,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next: boolean) {
      visible = next;
      for (const notify of listeners) notify();
      flush();
    },
    subscribers: () => listeners.size,
  };
}
