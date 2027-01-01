import {
  type MemoryHistoryAdapter,
  memoryHistory,
  type RouterUtils,
} from '@solidjs/router';

/** Give device Back the same guard as document history, before the URL changes. */
export function createEmbeddedHistory(): MemoryHistoryAdapter {
  const history = memoryHistory();
  const beforeLeave: RouterUtils['beforeLeave'] = {};
  const go = (delta: number) => {
    if (beforeLeave.current?.confirm(delta) !== false) history.go(delta);
  };
  return {
    ...history,
    go,
    back: () => go(-1),
    forward: () => go(1),
    utils: { go, beforeLeave },
  };
}
