import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { APP_COMPOSITION } from '@product/app-shell-harness/app-composition';
import { openAddress } from '@product/app-shell-harness/app-lifecycle';
import { ChessBoardFlows } from '@product/chess-board-core-shared/flows';
import { chessBoardSquareTestId } from '@product/chess-board-core-shared/probe';
import { CHESS_HARNESS_GAME } from '@product/chess-root-harness/chess-harness-game';
import { CONNECT_FOUR_HARNESS_GAME } from '@product/connect-four-harness/connect-four-harness-game';
import { openSpaceMode } from '@product/game-session-harness/game-navigation';
import { operateGameSession } from '@product/game-session-harness/game-session-controls';
import { readGameSessionProbe } from '@product/game-session-harness/game-session-probe';
import { registerHarnessGames } from '@product/game-session-harness/harness-game-of';
import {
  openSpacesTab,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { hostedSpaceCount } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { restartApp } from '@product/test-world-harness/actions';
import { actorPage } from '@product/test-world-harness/actor-page';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { openHarness } from './open-app-harness';

registerHarnessGames(APP_COMPOSITION, [
  CHESS_HARNESS_GAME,
  CONNECT_FOUR_HARNESS_GAME,
]);

const OPENING_MS = 60_000;
const BOARD = 'game-session-board';
const CHESS = chessBoardSquareTestId(BOARD, 'e2');
const CONNECT_FOUR = 'game-session-board-column-4';
const SIMULATED_WAIT_LIMIT_MS = 1_000;

type World = Awaited<ReturnType<typeof openHarness>>;

const tap = scenarioAction({
  name: 'tapOnTheWayToABoard',
  act: async (s, handle: string) =>
    (await actorUi(s, 'alice')).get(handle).tap({ timeoutMs: OPENING_MS }),
});

const playChessMove = scenarioAction({
  name: 'playFirstChessMove',
  act: async (s) =>
    new ChessBoardFlows(await actorUi(s, 'alice'), BOARD).drag('e2', 'e4'),
});

async function countPresses(s: World, run: () => Promise<void>) {
  const page = (await s.read(actorPage, 'alice')).ownerDocument;
  let presses = 0;
  const count = (): void => {
    presses += 1;
  };
  page.addEventListener('pointerdown', count, true);
  await run();
  page.removeEventListener('pointerdown', count, true);
  return presses;
}

async function boardReady(s: World, whereToMove: string) {
  await s.until((w) => readGameSessionProbe(w, 'alice'), {
    maxMs: OPENING_MS,
    pred: (view) => view?.current?.status === 'active',
  });
  const ui = await s.read(actorUi, 'alice');
  await ui.get(whereToMove).expect.visible({ timeoutMs: OPENING_MS });
  await ui.get('game-session-start').expect.hidden();
}

async function openBoard(
  s: World,
  whereToMove: string,
  open: () => Promise<unknown>
) {
  const now = () => s.read((w) => w.harness.clock.now());
  const from = await now();
  const presses = await countPresses(s, async () => {
    await open();
    await boardReady(s, whereToMove);
  });
  const waitedMs = (await now()) - from;
  expect(waitedMs).toBeLessThanOrEqual(SIMULATED_WAIT_LIMIT_MS);
  return presses;
}

const followLink = (s: World, path: string) => () =>
  s.apply(openAddress, 'alice', path);

const press =
  (s: World, ...handles: readonly string[]) =>
  async () => {
    for (const handle of handles) await s.apply(tap, handle);
  };

async function ownSpaceCard(w: ProductHarness): Promise<string> {
  const page = await actorPage(w, 'alice');
  const card = page.querySelector('[data-testid^="space-lobby-card-"]');
  return present(card?.getAttribute('data-testid'), 'the card of the space');
}

test.each(['guest', 'member'])(
  'a new %s needs one press from home, none from a link, and one more to move',
  async (who) => {
    await using s = await openHarness();
    if (who === 'member') await s.apply(signInWithGoogle, 'alice');
    await s.apply(openSpacesTab, 'alice');

    expect(await openBoard(s, CHESS, followLink(s, '/play/chess'))).toBe(0);
    const moving = await countPresses(s, async () => {
      await s.apply(playChessMove);
      await s.until((w) => readGameSessionProbe(w, 'alice'), {
        pred: (view) => (view?.current?.moves.length ?? 0) > 0,
      });
    });
    expect(moving).toBe(1);

    await using fresh = await openHarness();
    if (who === 'member') await fresh.apply(signInWithGoogle, 'alice');
    await fresh.apply(openSpacesTab, 'alice');
    expect(await openBoard(fresh, CHESS, press(fresh, Handles.playNow))).toBe(
      1
    );
  },
  240_000
);

test.each([false, true])(
  'Games opens a chosen board in two presses and leaves one hosted space (already hosting: %s)',
  async (hosting) => {
    await using s = await openHarness();
    if (hosting) await s.apply(startSpace, 'alice');
    await s.apply(openSpacesTab, 'alice');
    const choose = press(s, Handles.spacesGamesTab, 'browse-game-connect-four');
    expect(await openBoard(s, CONNECT_FOUR, choose)).toBe(2);
    await s.apply(openSpacesTab, 'alice');
    await s.apply(tap, Handles.spacesActiveTab);
    expect(await s.read(hostedSpaceCount, 'alice')).toBe(1);
  },
  120_000
);

test('a returning player gets a new board of their last game without a press, in the same space', async () => {
  await using s = await openHarness();
  await s.apply(startSpace, 'alice');
  await s.apply(openSpaceMode, 'alice', 'vs-bot', 'connect-four');
  await s.apply(tap, 'game-session-start');
  await boardReady(s, CONNECT_FOUR);
  const played = await s.read((w) => readGameSessionProbe(w, 'alice'));
  const first = present(played?.current, 'the first Connect Four game');
  await s.apply(operateGameSession, 'alice', { operation: 'resign' });
  await s.apply(openSpacesTab, 'alice');
  const space = await s.read(ownSpaceCard);
  await s.apply(restartApp, 'alice');

  expect(await openBoard(s, CONNECT_FOUR, followLink(s, '/play'))).toBe(0);
  const opened = await s.read((w) => readGameSessionProbe(w, 'alice'));
  const next = present(opened?.current, 'the next Connect Four game');
  expect(next.id).not.toBe(first.id);
  expect(next.moves).toHaveLength(0);
  await s.apply(openSpacesTab, 'alice');
  expect(await s.read(ownSpaceCard)).toBe(space);
  expect(await s.read(hostedSpaceCount, 'alice')).toBe(1);
}, 240_000);

test.each(['guest', 'member'])(
  'the game a returning %s left is one press from home and none from the icon or an open board',
  async (who) => {
    await using s = await openHarness();
    if (who === 'member') await s.apply(signInWithGoogle, 'alice');
    await openBoard(s, CHESS, followLink(s, '/play/chess'));
    const left = await s.read((w) => readGameSessionProbe(w, 'alice'));

    await s.apply(restartApp, 'alice');
    expect(await openBoard(s, CHESS, () => Promise.resolve())).toBe(0);

    await s.apply(openSpacesTab, 'alice');
    await s.apply(restartApp, 'alice');
    await s.apply(openSpacesTab, 'alice');
    const card = await s.read(ownSpaceCard);
    expect(await openBoard(s, CHESS, press(s, card))).toBe(1);

    await s.apply(openSpacesTab, 'alice');
    expect(await openBoard(s, CHESS, followLink(s, '/play'))).toBe(0);
    const back = await s.read((w) => readGameSessionProbe(w, 'alice'));
    expect(back?.current?.id).toBe(left?.current?.id ?? 'no game');
  },
  240_000
);
