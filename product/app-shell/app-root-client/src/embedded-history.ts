import {
  type MemoryHistoryAdapter,
  memoryHistory,
  type RouterUtils,
} from '@solidjs/router';

export function createEmbeddedHistory(
  entries: MemoryHistoryAdapter = memoryHistory()
): MemoryHistoryAdapter {
  const beforeLeave: RouterUtils['beforeLeave'] = {};
  const go = (delta: number) => {
    if (beforeLeave.current?.confirm(delta) !== false) entries.go(delta);
  };
  return {
    ...entries,
    go,
    back: () => go(-1),
    forward: () => go(1),
    utils: { go, beforeLeave },
  };
}
