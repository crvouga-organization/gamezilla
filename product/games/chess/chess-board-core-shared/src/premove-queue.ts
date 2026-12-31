import { assert } from '@platform/assert-shared/singleton';
import type { Move, Square } from './types';

export type QueuedPremove = {
  readonly from: Square;
  readonly to: Square;
  readonly promotion?: NonNullable<Move['promotion']>;
};

export type PremoveQueue = {
  list(): readonly QueuedPremove[];
  shift(): QueuedPremove | null;
  enqueue(m: QueuedPremove): boolean;
  clear(): void;
  cancelLast(): void;
  setMax(n: number): void;
  subscribe(fn: () => void): () => void;
};

const DEFAULT_MAX = 5;

function queueCapacity(max: number): number {
  assert.nonNegativeInteger(
    max,
    'premove limit must be a non-negative integer'
  );
  return Math.max(1, max);
}

export function createPremoveQueue(max: number = DEFAULT_MAX): PremoveQueue {
  let items: QueuedPremove[] = [];
  let capacity = queueCapacity(max);
  const listeners = new Set<() => void>();

  const notify = (): void => {
    for (const fn of listeners) fn();
  };

  return {
    list: () => items,
    shift() {
      const first = items[0];
      if (first === undefined) return null;
      items = items.slice(1);
      notify();
      return first;
    },
    enqueue(m) {
      if (
        items.length >= capacity ||
        items.some(
          (queued) =>
            queued.from === m.from &&
            queued.to === m.to &&
            queued.promotion === m.promotion
        )
      )
        return false;
      items = [...items, m];
      notify();
      return true;
    },
    clear() {
      if (items.length === 0) return;
      items = [];
      notify();
    },
    cancelLast() {
      if (items.length === 0) return;
      items = items.slice(0, -1);
      notify();
    },
    setMax(n) {
      const next = queueCapacity(n);
      if (next === capacity) return;
      capacity = next;
      if (items.length > capacity) items = items.slice(0, capacity);
      notify();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}
