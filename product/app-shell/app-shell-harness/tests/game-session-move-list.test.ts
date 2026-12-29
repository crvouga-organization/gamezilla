import { expect, test } from 'bun:test';
import type { Driver, DriverNode } from '@platform/ui-testing-shared/driver';
import { TimeoutError } from '@platform/ui-testing-shared/timeout-error';
import { withBoardMoves } from '@product/app-shell-harness/game-session-move-list';

function stage(drawn: { trigger: boolean; result: boolean }) {
  let expanded = false;
  const taps: string[] = [];
  const unused = (): never => {
    throw new Error('not part of this example');
  };
  const shown = (id: string): boolean => {
    if (id === 'board-moves') return drawn.trigger;
    if (id === 'game-result-close') return drawn.result;
    return id === 'game-show-result' && !drawn.result && taps.includes(id);
  };
  const node = (id: string): DriverNode => ({
    get: unused,
    tap: async () => {
      taps.push(id);
      if (id === 'board-moves') expanded = !expanded;
      if (id === 'game-result-close') drawn.result = false;
    },
    tapAt: unused,
    drag: unused,
    layout: unused,
    input: unused,
    selectFile: unused,
    clear: unused,
    key: unused,
    scroll: unused,
    wait: unused,
    text: unused,
    attribute: async () => String(expanded),
    isVisible: async () => shown(id),
    expect: {
      visible: async () => {
        if (id === 'board-moves') drawn.trigger = true;
      },
      hidden: unused,
      text: unused,
    },
  });
  const ui: Driver = {
    kind: 'move-list-example',
    launch: unused,
    close: unused,
    key: async () => undefined,
    snapshotHtml: unused,
    get: node,
  };
  return { ui, taps, listed: () => expanded && !drawn.result };
}

const readFrom =
  (listed: () => boolean, before?: () => void) => async (): Promise<string> => {
    before?.();
    if (!listed()) throw new TimeoutError('the move never showed', 0);
    return 'e2';
  };

// regression: journey-looks-for-moves-before-they-are-offered
test('the moves are opened although their button is drawn after the board', async () => {
  const drawn = { trigger: false, result: false };
  const { ui, listed } = stage(drawn);
  expect(await withBoardMoves(ui, readFrom(listed))).toBe('e2');
});

test('a result that comes over the opened moves is put away and they are read again', async () => {
  const drawn = { trigger: true, result: false };
  const { ui, listed, taps } = stage(drawn);
  let looks = 0;
  const read = readFrom(listed, () => {
    looks += 1;
    if (looks === 1) drawn.result = true;
  });
  expect(await withBoardMoves(ui, read)).toBe('e2');
  expect(taps.slice(0, 2)).toEqual(['board-moves', 'game-result-close']);
});

test('a jump or a freeze is never taken for a late button', async () => {
  const { ui } = stage({ trigger: true, result: false });
  const frozen = new Error('The main thread froze');
  await expect(withBoardMoves(ui, () => Promise.reject(frozen))).rejects.toBe(
    frozen
  );
});
