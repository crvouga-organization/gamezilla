import { expect, test } from 'bun:test';
import {
  establishMultiplayerSearch,
  openMultiplayerJourney,
  startMultiplayerSearch,
} from '@product/app-shell-harness/multiplayer-journey';
import { openMultiplayerFind } from '@product/app-shell-harness/multiplayer-time-control-gesture';
import { Handles } from '@product/test-ids-shared/handles';
import { loadingScreen } from './loading-permission-screen';

test('a loading permission surface does not count as a completed search', async () => {
  // regression: multiplayer-search-transient-denial
  const { ui, taps } = loadingScreen();
  await startMultiplayerSearch('5+0')(ui);
  expect(taps).toEqual([
    Handles.navBack,
    'multiplayer-clock-select',
    'multiplayer-time-control-5-0',
    'multiplayer-find',
  ]);
});

test('a chess journey selects Chess in Find a match when Connect Four was selected', async () => {
  // regression: chess-journey-inherits-other-game-choice
  const { ui, taps } = loadingScreen();
  const get = ui.get.bind(ui);
  const mode = Handles.spaceMode('multiplayer');
  let modeReady = false;
  let target = 'connect-four';
  let pickerOpen = false;
  ui.get = (id) => {
    const node = get(id);
    return {
      ...node,
      attribute: async (name) =>
        id === Handles.spaceGameSelect && name === 'data-target'
          ? target
          : node.attribute(name),
      wait: async (state, options) => {
        if (id !== mode) return node.wait(state, options);
        expect(state).toBe('enabled');
        modeReady = true;
      },
      isVisible: async () => {
        if (id === mode) return true;
        if (id === Handles.spaceGameOption('chess')) return pickerOpen;
        return node.isVisible();
      },
      tap: async () => {
        taps.push(id);
        if (id === mode) expect(modeReady).toBe(true);
        if (id === Handles.spaceGameSelect) pickerOpen = true;
        if (id === Handles.spaceGameOption('chess')) target = 'chess';
      },
    };
  };
  await openMultiplayerJourney(ui);
  expect(taps).toEqual([
    mode,
    Handles.spaceGameSelect,
    Handles.spaceGameOption('chess'),
  ]);
});

// regression: live-multiplayer-leftover-game
test('a monitor left in an unfinished game retires it before finding a new opponent', async () => {
  const { ui, taps } = loadingScreen(true);
  await startMultiplayerSearch('5+0')(ui);
  expect(taps).toEqual([
    'multiplayer-open-commands',
    'multiplayer-abort',
    'multiplayer-confirm',
    'multiplayer-dismiss',
    Handles.navBack,
    'multiplayer-clock-select',
    'multiplayer-time-control-5-0',
    'multiplayer-find',
  ]);
});

// regression: multiplayer-given-search-not-landed
test('a pre-existing search waits for its accepted waiting row before the next person searches', async () => {
  const { ui, taps } = loadingScreen();
  await establishMultiplayerSearch('5+0')(ui);
  expect(taps).toEqual([
    Handles.navBack,
    'multiplayer-clock-select',
    'multiplayer-time-control-5-0',
    'multiplayer-find',
    'waiting-row-shown',
  ]);
});

// regression: live-multiplayer-wrong-time-control
test('a previous 2+1 choice is changed to the requested 5+0 before finding an opponent', async () => {
  const { ui, taps } = loadingScreen();
  await startMultiplayerSearch('5+0')(ui);
  expect(await ui.get('multiplayer-clock-select').attribute('data-value')).toBe(
    '5+0'
  );
  expect(taps).toEqual([
    Handles.navBack,
    'multiplayer-clock-select',
    'multiplayer-time-control-5-0',
    'multiplayer-find',
  ]);
});

test('an unchanged 2+1 clock refuses to start a search requested at 5+0', async () => {
  const { ui, taps } = loadingScreen();
  const get = ui.get.bind(ui);
  ui.get = (id) => ({ ...get(id), key: async () => {} });
  await expect(startMultiplayerSearch('5+0')(ui)).rejects.toThrow(
    '5+0 was not selected'
  );
  expect(taps).not.toContain('multiplayer-find');
});

// regression: multiplayer-find-before-result-paints
// regression: multiplayer-find-fresh-hub-paints-late
// regression: multiplayer-find-folded-result-details
test.each(['result', 'setup', 'result dialog'])(
  'Find waits for a delayed %s',
  async (destination) => {
    const { ui, taps } = loadingScreen();
    const get = ui.get.bind(ui);
    let ready = false;
    function destinationId(): string {
      if (destination === 'setup' || taps.includes(Handles.navBack))
        return 'multiplayer-find';
      if (
        destination === 'result dialog' &&
        !taps.includes('game-result-close')
      )
        return 'game-result-close';
      return 'multiplayer-game';
    }
    ui.get = (id) => {
      const node = get(id);
      return {
        ...node,
        isVisible: async () =>
          id === Handles.navBack || (ready && id === destinationId()),
        wait: async (state, options) => {
          expect(state).toBe('visible');
          const candidates = [id, ...(options?.visibleOr ?? [])];
          if (candidates.includes(Handles.navBack)) return;
          ready = true;
          expect(candidates).toContain(destinationId());
        },
      };
    };
    await openMultiplayerFind(ui);
    expect(taps).toEqual(
      destination === 'setup'
        ? []
        : destination === 'result dialog'
          ? ['game-result-close', Handles.navBack]
          : [Handles.navBack]
    );
  }
);
