import type { Driver, DriverNode } from '@platform/ui-testing-shared/driver';

const LAST_MOVE = 'game-session-review-move-13';

export type Ending = {
  readonly at: 'before' | 'while-tapping' | 'while-waiting' | 'never';
  readonly shows: 'dialog' | 'button';
};

export function finishingGame(ending: Ending): {
  readonly ui: Driver;
  readonly taps: readonly string[];
} {
  const taps: string[] = [];
  let list = false;
  let ended = ending.at === 'before';
  let dialog = ended && ending.shows === 'dialog';
  const unused = (): never => {
    throw new Error('unused gesture');
  };
  const visible = (id: string): boolean => {
    if (id === 'board-moves') return true;
    if (id === 'game-result-close') return dialog;
    if (id === 'game-show-result') return ended && !dialog;
    return id === LAST_MOVE && list && !dialog;
  };
  const end = (): void => {
    ended = true;
    dialog = ending.shows === 'dialog';
    list = false;
  };
  const wait = (ids: readonly string[]): void => {
    if (ending.at === 'while-waiting' && !ended) end();
    if (!ids.some(visible)) throw new Error(`Timed out waiting for ${ids[0]}`);
  };
  const tap = (id: string): void => {
    if (ending.at === 'while-tapping' && !ended) end();
    if (dialog && id === 'board-moves') throw new Error('covered by the scrim');
    taps.push(id);
    if (id === 'game-result-close') dialog = false;
    if (id === 'game-show-result') dialog = true;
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
      if (dialog) dialog = false;
      else list = false;
    },
    get: node,
  };
  return { ui, taps };
}
