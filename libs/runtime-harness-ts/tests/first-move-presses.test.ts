import '@libs/harness-ts/preload';

import { expect, test } from 'bun:test';
import { readGameSessionProbe } from '@libs/game-session-harness-ts/game-session-probe';
import { actorPage } from '@libs/harness-ts/actor-page';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { openSpacesTab } from '@libs/spaces-harness-ts/space-actions';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { ChessBoardFlows } from '@pkgs/chess-board-core-shared-ts/flows';
import type { Driver } from '@pkgs/ui-testing-root-shared-ts/driver';
import { openHarness } from './open-app-harness';

const PRESS_LIMIT = 2;
const OPENING_MS = 60_000;
const BOARD = 'game-session-board';

function countPresses(page: HTMLElement) {
  const presses = { count: 0 };
  const count = () => {
    presses.count += 1;
  };
  page.ownerDocument.addEventListener('pointerdown', count, true);
  return {
    presses,
    [Symbol.dispose]: () =>
      page.ownerDocument.removeEventListener('pointerdown', count, true),
  };
}

const FIRST_MOVES: Readonly<Record<string, (ui: Driver) => Promise<void>>> = {
  chess: (ui) => new ChessBoardFlows(ui, BOARD).drag('e2', 'e4'),
  'connect-four': (ui) => ui.get(`${BOARD}-column-4`).tap(),
};

test.each(Object.keys(FIRST_MOVES))(
  'a newcomer moves in %s within two presses of the home screen',
  async (game) => {
    await using s = await openHarness();
    const actor = 'alice';
    await s.apply(openSpacesTab, actor);
    using counted = countPresses(await s.read(actorPage, actor));
    const ui = await s.read(actorUi, actor);

    await ui.get(Handles.quickPlay(game)).tap();
    await s.until((world) => readGameSessionProbe(world, actor), {
      maxMs: OPENING_MS,
      pred: (view) => view?.current?.status === 'active',
    });
    await ui.get(BOARD).expect.visible({ timeoutMs: OPENING_MS });
    await FIRST_MOVES[game]?.(ui);

    const moved = await s.until((world) => readGameSessionProbe(world, actor), {
      pred: (view) => (view?.current?.moves.length ?? 0) > 0,
    });
    expect(moved?.current?.mode).toBe('vs-bot');
    expect(counted.presses.count).toBeLessThanOrEqual(PRESS_LIMIT);
  },
  120_000
);
