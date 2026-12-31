import type { Driver, DriverNode } from '@platform/ui-testing-shared/driver';

const LAST_MOVE = 'game-session-review-move-13';

export function finishingGame(options: {
  readonly resultArrives: 'before' | 'while-waiting' | 'never';
}): { readonly ui: Driver; readonly taps: readonly string[] } {
  const taps: string[] = [];
  let list = false;
  let result = options.resultArrives === 'before';
  let due = options.resultArrives === 'while-waiting';
  const unused = (): never => {
    throw new Error('unused gesture');
  };
  const visible = (id: string): boolean => {
    if (id === 'board-moves') return true;
    if (id === 'game-result-close') return result;
    if (id === 'game-show-result') return !result;
    return id === LAST_MOVE && list && !result;
  };
  const wait = (ids: readonly string[]): void => {
    if (due) {
      due = false;
      result = true;
      list = false;
    }
    if (!ids.some(visible)) throw new Error(`Timed out waiting for ${ids[0]}`);
  };
  const tap = (id: string): void => {
    taps.push(id);
    if (id === 'game-result-close') result = false;
    if (id === 'game-show-result') result = true;
    if (id === 'board-moves') list = !list;
  };
  const node = (id: string): DriverNode => ({
    get: unused,
    tapAt: unused,
    drag: unused,
    layout: unused,
    selectFile: unused,
    input: unused,
    clear: unused,
    key: unused,
    scroll: unused,
    text: unused,
    attribute: async () => String(list),
    isVisible: async () => visible(id),
    tap: async () => tap(id),
    wait: async (_state, extra) => wait([id, ...(extra?.visibleOr ?? [])]),
    expect: {
      visible: async () => wait([id]),
      hidden: unused,
      text: unused,
    },
  });
  const ui: Driver = {
    kind: 'script',
    launch: unused,
    close: unused,
    snapshotHtml: unused,
    key: async () => {
      if (result) result = false;
      else list = false;
    },
    get: node,
  };
  return { ui, taps };
}
