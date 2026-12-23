import { expect, test } from 'bun:test';
import { PLAY_E5 } from '@libs/runtime-harness-ts/multiplayer-journey';
import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';

function boardIgnoring(ignoredPairs: number): {
  readonly ui: Driver;
  readonly pairs: () => number;
} {
  let taps = 0;
  const unused = (): never => {
    throw new Error('not part of this example');
  };
  const moved = (): boolean => taps / 2 > ignoredPairs;
  const node = (id: string): DriverNode => ({
    get: unused,
    attribute: unused,
    tapAt: () =>
      new Promise<void>((resolve) => {
        taps += 1;

        resolve();
      }),
    drag: unused,
    selectFile: unused,
    input: unused,
    clear: unused,
    key: unused,
    scroll: unused,
    wait: unused,
    isVisible: unused,
    text: unused,
    tap: unused,
    layout: () => Promise.resolve({ x: 0, y: 0, width: 400, height: 400 }),
    expect: {
      visible: () => Promise.resolve(),
      hidden: unused,
      text: (expected) => {
        if (id === 'multiplayer-move-1' && expected === 'e4')
          return Promise.resolve();
        if (id !== 'multiplayer-move-2') return unused();
        if (!moved())
          return Promise.reject(new Error('Timed out waiting for text "e5"'));
        return Promise.resolve();
      },
    },
  });
  const ui: Driver = {
    kind: 'board-example',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: unused,
    get: node,
  };
  return { ui, pairs: () => taps / 2 };
}

type OpponentBoardState = {
  arrived: boolean;
  taps: number;
  readonly actions: string[];
};

function expectOpponentBoardText(
  state: OpponentBoardState,
  id: string,
  expected: string,
  unused: () => never
): void {
  if (id === 'multiplayer-move-1' && expected === 'e4') {
    state.arrived = true;
    state.actions.push('observe-e4');
    return;
  }
  if (id !== 'multiplayer-move-2') return unused();
  if (expected === 'e5' && state.taps >= 2) return;
  throw new Error('Timed out waiting for text "e5"');
}

function boardAwaitingOpponentsMove(): {
  readonly ui: Driver;
  readonly actions: () => readonly string[];
} {
  const state: OpponentBoardState = {
    arrived: false,
    taps: 0,
    actions: [],
  };
  const unused = (): never => {
    throw new Error('not part of this example');
  };
  const node = (id: string): DriverNode => ({
    get: unused,
    attribute: unused,
    tapAt: () =>
      new Promise<void>((resolve) => {
        if (!state.arrived)
          throw new Error('e4 has not arrived on Black device');
        state.taps += 1;
        state.actions.push('tap');
        resolve();
      }),
    drag: unused,
    selectFile: unused,
    input: unused,
    clear: unused,
    key: unused,
    scroll: unused,
    wait: unused,
    isVisible: unused,
    text: unused,
    tap: unused,
    layout: () => Promise.resolve({ x: 0, y: 0, width: 400, height: 400 }),
    expect: {
      visible: unused,
      hidden: unused,
      text: (expected) =>
        new Promise<void>((resolve) => {
          expectOpponentBoardText(state, id, expected, unused);
          resolve();
        }),
    },
  });
  const ui: Driver = {
    kind: 'board-example',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: unused,
    get: node,
  };
  return { ui, actions: () => state.actions };
}

// regression: multiplayer-journey-moves-before-opponent-update
test('Black waits for the accepted e2-e4 before tapping e7-e5', async () => {
  const { ui, actions } = boardAwaitingOpponentsMove();
  await PLAY_E5(ui);
  expect(actions()).toEqual(['observe-e4', 'tap', 'tap']);
});

// regression: multiplayer-move-lost-before-board-takes-input
test('Black plays e7-e5 again when the board did not take the first try', async () => {
  const { ui, pairs } = boardIgnoring(2);
  await PLAY_E5(ui);
  expect(pairs()).toBe(3);
});

test('Black plays e7-e5 once when the board takes it at once', async () => {
  const { ui, pairs } = boardIgnoring(0);
  await PLAY_E5(ui);
  expect(pairs()).toBe(1);
});

test('a board that never takes the move fails the step', async () => {
  const { ui } = boardIgnoring(Number.POSITIVE_INFINITY);
  await expect(PLAY_E5(ui)).rejects.toThrow('waiting for text');
});
