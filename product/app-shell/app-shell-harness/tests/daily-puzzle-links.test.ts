import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createNoopLogger } from '@platform/logger-shared/logger';
import {
  dailyDayOf,
  dailyPuzzleIdOf,
  UTC_DAY_MS,
} from '@platform/turn-game-shared/daily-puzzles';
import { personalApiPath } from '@product/app-root-client/personal-request';
import { openAddress } from '@product/app-shell-harness/app-lifecycle';
import { requirePresent } from '@product/app-shell-harness/present-value';
import { seedBuiltInPacks } from '@product/app-shell-server/seed-built-in-packs';
import { PUZZLE_GAME_OUTLINES } from '@product/game-plugins-shared/puzzle-game-outlines';
import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { readPuzzleOnBoard } from '@product/game-session-harness/puzzle-probe';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import {
  restartApp,
  restoreNetwork,
} from '@product/test-world-harness/actions';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import {
  accountIdOf,
  serverKnowsDeviceAs,
} from '@product/test-world-harness/identity';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { cutConnection } from '@product/test-world-harness/platform';
import { openHarness } from './open-app-harness';

const prepare = scenarioAction({
  name: 'prepareDailyLink',
  act: (s, today: number) => {
    s.session.scheduler.clock.set(
      dailyDayOf(today) * UTC_DAY_MS + UTC_DAY_MS / 2
    );
  },
});
const deploy = scenarioAction({
  name: 'deployDailyPacks',
  act: (s) =>
    seedBuiltInPacks({
      sqlClient: s.harness.serverSql.sqlClient,
      logger: createNoopLogger(),
      clock: s.harness.clock,
    }),
});

const actor = 'bob';
const wait = { timeoutMs: 15_000 };
const games = [
  { game: 'numberlink', board: 'numberlink-board', last: 1059 },
  { game: 'sokoban', board: 'sokoban-board', last: 1092 },
  { game: 'word-tiles', board: 'word-tiles-puzzle-rack', last: 144 },
] as const;

async function expectPrivatePlay(s: OpenHarness): Promise<void> {
  const personal = await s.read(({ harness }) =>
    harness.loadBalancer
      .inspect()
      .recentRoutes.filter(({ from }) => from === actor)
      .map(({ path }) => personalApiPath(path))
      .filter((path) => path !== null)
  );
  expect(personal).toEqual([]);
  expect(await s.read(serverKnowsDeviceAs, actor)).toBeNull();
}

function scheduledId(game: string, number: number) {
  const calendar = requirePresent(
    PUZZLE_GAME_OUTLINES.daily.find(({ id }) => id === game),
    'scheduled game'
  );
  return requirePresent(
    dailyPuzzleIdOf(calendar.daily, dailyDayOf(number)),
    'scheduled puzzle'
  );
}

async function expectBoard(
  s: OpenHarness,
  game: string,
  board: string,
  number: number
) {
  const ui = await s.read(actorUi, actor);
  await ui.get(board).expect.visible(wait);
  const id = scheduledId(game, number);
  const attempt = ui.get('content-attempt');
  expect(await attempt.attribute('data-sourceid')).toStartWith(
    `bundled:${game}:${id}:`
  );
  expect(await attempt.attribute('data-packrevisionid')).toStartWith(
    `bundled:${game}:`
  );
}

const historyBack = scenarioAction({
  name: 'backFromArchivedPuzzle',
  act: (world) => present(world.actors.get(actor), 'puzzle player').goBack(),
});

test.each([
  { game: 'numberlink', number: 21, exit: 'toolbar' },
  { game: 'numberlink', number: 21, exit: 'history' },
  { game: 'numberlink', number: 21, exit: 'minimize' },
  { game: 'sokoban', number: 21, exit: 'toolbar' },
  { game: 'word-tiles', number: 21, exit: 'history' },
  { game: 'chess', number: 810, exit: 'toolbar' },
])(
  '$exit from $game No. $number returns to its selected archive entry',
  async ({ game, number, exit }) => {
    await using s = await openHarness({ seed: 2112 });
    await s.apply(prepare, Math.max(32, number + 1));
    const ui = await s.read(actorUi, actor);
    await ui.get(Handles.spacesGamesTab).tap();
    await ui.get('browse-mode-puzzle').tap();
    await ui.get('daily-puzzles-entry').tap();
    await ui.get('daily-puzzles-archive').tap();
    const archive = ui.get(`daily-puzzle-archive-${game}`);
    await archive.tap();
    const more = ui.get('daily-puzzle-archive-more');
    await more.tap();
    if (number === 21) await more.expect.hidden();
    const selected = ui.get(`daily-puzzle-day-${number}`);
    expect(await selected.attribute('href')).toBe(`/daily/${game}/${number}`);
    await selected.tap();
    if (game === 'chess') {
      await ui.get(Handles.puzzleFeedBoard).expect.visible(wait);
      expect(await s.read(readPuzzleOnBoard, actor)).toBe(
        scheduledId(game, number)
      );
      expect(await ui.get(Handles.navBack).attribute('aria-label')).toBe(
        'Back to Chess'
      );
    } else {
      const { board } = present(
        games.find((g) => g.game === game),
        'puzzle game'
      );
      await expectBoard(s, game, board, number);
    }
    if (game === 'numberlink' && exit === 'toolbar') {
      await ui.get('content-open-progress').tap();
      await ui.get('content-attempt-progress').expect.visible();
      await ui.get(Handles.navBack).tap();
      await expectBoard(s, game, 'numberlink-board', number);
    }
    if (exit === 'history') await s.apply(historyBack);
    else
      await ui
        .get(exit === 'toolbar' ? Handles.navBack : Handles.spaceClose)
        .tap();
    await selected.expect.visible(wait);
    expect(await selected.attribute('aria-current')).toBe('page');
    if (number === 21) await more.expect.hidden();
    await ui.get(Handles.navBack).tap();
    await archive.expect.visible();
    await archive.tap();
    await more.expect.visible();
    expect(await selected.attribute('aria-current')).toBeNull();
  },
  120_000
);

test('a direct link to a prior day still goes back to the in-room daily puzzle', async () => {
  await using s = await openHarness({ seed: 2112 });
  await s.apply(prepare, 32);
  await s.apply(openAddress, actor, '/daily/numberlink/21');
  await expectBoard(s, 'numberlink', 'numberlink-board', 21);
  const ui = await s.read(actorUi, actor);
  await ui.get(Handles.navBack).tap();
  await ui.get('puzzle-pack-daily').expect.visible(wait);
  await ui.get('daily-puzzle-archive-screen').expect.hidden();
}, 120_000);

test.each(games)(
  'a guest opens the published $game daily beyond the starter packs without sending personal data',
  async ({ game, board }) => {
    await using s = await openHarness({ seed: 2112 });
    const today = 32;
    await s.apply(prepare, today);
    await s.apply(deploy);
    await s.apply(openAddress, actor, `/daily/${game}/${today}`);
    await expectBoard(s, game, board, today);
    await expectPrivatePlay(s);
  },
  120_000
);

test.each(games)(
  'a guest opens $game No. $last in a later season from the public release alone',
  async ({ game, board, last }) => {
    await using s = await openHarness({ seed: 2112 });
    await s.apply(prepare, last + 1);
    await s.apply(openAddress, actor, `/daily/${game}/${last}`);
    await expectBoard(s, game, board, last);
    await expectPrivatePlay(s);
  },
  120_000
);

test.each(['guest', 'signed-in player'])(
  'a %s opens Numberlink 31 on January 1',
  async (player) => {
    await using s = await openHarness({ seed: 2112 });
    await s.apply(prepare, 32);
    await s.apply(deploy);
    if (player === 'signed-in player') await s.apply(signInWithGoogle, actor);
    await s.apply(openAddress, actor, '/daily/numberlink/31');
    await expectBoard(s, 'numberlink', 'numberlink-board', 31);
    if (player === 'guest') await expectPrivatePlay(s);
  },
  120_000
);

test('a missing published pack offers retry and opens the same day once published', async () => {
  await using s = await openHarness({ seed: 2112 });
  await s.apply(prepare, 32);
  await s.apply(signInWithGoogle, actor);
  await s.apply(openAddress, actor, '/daily/numberlink/31');
  const ui = await s.read(actorUi, actor);
  await ui.get('daily-puzzle-unavailable').expect.visible(wait);
  await s.apply(deploy);
  await ui.get('daily-puzzle-retry').tap();
  await expectBoard(s, 'numberlink', 'numberlink-board', 31);
}, 120_000);

test('a guest opens a scheduled Chess puzzle when its calendar repeats', async () => {
  await using s = await openHarness({ seed: 2112 });
  await s.apply(prepare, 810);
  await s.apply(openAddress, actor, '/daily/chess/810');
  const ui = await s.read(actorUi, actor);
  await ui.get(Handles.puzzleFeedBoard).expect.visible(wait);
  expect(await s.read(readPuzzleOnBoard, actor)).toBe(
    scheduledId('chess', 810)
  );
  expect(await s.read(accountIdOf, actor)).toBeNull();
}, 120_000);

test('Chess reports a missing scheduled puzzle when the server lacks its row', async () => {
  await using s = await openHarness({ seed: 2112 });
  await s.apply(prepare, 32);
  await s.apply(openAddress, actor, '/daily/chess/32');
  const ui = await s.read(actorUi, actor);
  await ui.get(Handles.puzzleFeedLinkUnavailable).expect.visible(wait);
  await ui.get(Handles.puzzleFeedBoard).expect.hidden();
}, 120_000);

test('a missing offline daily keeps the linked day and recovers when the connection returns', async () => {
  await using s = await openHarness({ seed: 2112 });
  await s.apply(prepare, 32);
  await cutConnection({ s }, actor);
  await s.apply(openAddress, actor, '/daily/numberlink/31');
  const ui = await s.read(actorUi, actor);
  await ui.get('daily-puzzle-offline').expect.visible(wait);
  await ui.get('daily-puzzle-retry').expect.visible(wait);
  await ui.get('puzzle-pack-daily-play').expect.hidden();
  await ui.get('daily-puzzle-retry').tap();
  await expectPrivatePlay(s);
  await s.apply(restoreNetwork);
  await expectBoard(s, 'numberlink', 'numberlink-board', 31);
  await expectPrivatePlay(s);
}, 120_000);

test('a guest with no connection can open a starter daily immediately', async () => {
  await using s = await openHarness({ seed: 2112 });
  await s.apply(prepare, 32);
  await cutConnection({ s }, actor);
  await s.apply(openAddress, actor, '/daily/numberlink/21');
  await expectBoard(s, 'numberlink', 'numberlink-board', 21);
  await expectPrivatePlay(s);
}, 120_000);

test('a guest can resume a previously opened public daily after an offline restart', async () => {
  await using s = await openHarness({ seed: 2112 });
  await s.apply(prepare, 32);
  await s.apply(openAddress, actor, '/daily/numberlink/31');
  await expectBoard(s, 'numberlink', 'numberlink-board', 31);
  const ui = await s.read(actorUi, actor);
  const id = await ui.get('content-attempt').attribute('data-attemptid');
  expect(id).toBeTruthy();
  await cutConnection({ s }, actor);
  await s.apply(restartApp, actor);
  await s.apply(openAddress, actor, '/daily/numberlink/31');
  await expectBoard(s, 'numberlink', 'numberlink-board', 31);
  const resumed = await s.read(actorUi, actor);
  expect(await resumed.get('content-attempt').attribute('data-attemptid')).toBe(
    id
  );
  await expectPrivatePlay(s);
}, 120_000);

test('the in-game daily action also offers recovery when the published pack is missing', async () => {
  await using s = await openHarness({ seed: 2112 });
  await s.apply(prepare, 32);
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
  await s.apply(pickGame, actor, 'numberlink');
  const ui = await s.read(actorUi, actor);
  await ui.get(Handles.gameChoice('puzzle-daily')).tap();
  await ui.get('daily-puzzle-unavailable').expect.visible(wait);
  await ui.get('daily-puzzle-retry').expect.visible(wait);
  await ui.get('puzzle-pack-daily-play').expect.hidden();
}, 120_000);

test('an offline guest gets a connection action on a Chess daily link', async () => {
  await using s = await openHarness({ seed: 2112 });
  await s.apply(prepare, 364);
  await cutConnection({ s }, actor);
  await s.apply(openAddress, actor, '/daily/chess/364');
  const ui = await s.read(actorUi, actor);
  await ui.get(Handles.puzzleFeedOffline).expect.visible(wait);
  await ui.get(Handles.puzzleFeedBoard).expect.hidden();
}, 120_000);

test('the Chess daily setup offers recovery if the scheduled row never arrives', async () => {
  await using s = await openHarness({ seed: 2112 });
  await s.apply(prepare, 32);
  await s.apply(startSpace, actor);
  await s.apply(pickGame, actor, 'chess');
  await s.apply(openGameChoice, actor, 'puzzle-daily');
  const ui = await s.read(actorUi, actor);
  await ui.get('daily-puzzle-failed').expect.visible(wait);
  await ui.get('daily-puzzle-retry').expect.visible(wait);
  await ui.get('puzzle-feed-daily').expect.hidden();
}, 120_000);
