import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import { chessBoardSquareTestId } from '@product/chess-board-core-shared/probe';
import { multiplayerBoardShown } from '@product/game-matchmaking-harness/multiplayer-board';
import { sendMultiplayerCommand } from '@product/game-matchmaking-harness/multiplayer-commands';
import { multiplayerView } from '@product/game-matchmaking-harness/multiplayer-reads';
import { seekGameOpponentInLocalSpace } from '@product/game-matchmaking-harness/opponent-seeking';
import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { restartApp } from '@product/test-world-harness/actions';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { playerIdOf } from '@product/test-world-harness/identity';
import {
  aMemberArrives,
  type MeteredApp,
  openMeteredApp,
  press,
} from './action-meter';
import { type BoardMove, EIGHT_MOVES } from './eight-moves';
import { expectPlanned } from './held-to-model';
import { MATCHES_IN_A_YEAR, seedAYearOfPlay } from './year-of-play';

const MINUTE = 60_000;
const PEOPLE = ['alice', 'bob'] as const;

const moveOnTheBoard = scenarioAction({
  name: 'moveOnTheBoard',
  act: async (s, person: string, move: BoardMove) => {
    const ui = await actorUi(s, person);
    for (const square of move)
      await ui
        .get(chessBoardSquareTestId(Handles.multiplayerBoard, square))
        .key('enter');
  },
});

async function playAMatch({ s, pass }: MeteredApp): Promise<void> {
  const boardsAt = async (revision: number) => {
    for (const person of PEOPLE)
      await s.until((world) => multiplayerBoardShown(world, person), {
        maxMs: MINUTE,
        pred: (board) => board.revision === revision,
      });
  };
  await boardsAt(0);
  await pass(1_000);
  const { game } = await s.read((world) => multiplayerView(world, 'bob'));
  const { id, white_id } = present(game, 'a match to play');
  const alice = await s.read(playerIdOf, 'alice');
  const [white, black] = white_id === alice ? PEOPLE : PEOPLE.toReversed();
  for (const [place, move] of EIGHT_MOVES.entries()) {
    const mover = place % 2 === 0 ? white : black;
    await s.apply(moveOnTheBoard, String(mover), move);
    await boardsAt(place + 1);
    await pass(5_000);
  }
  await s.apply(sendMultiplayerCommand, String(black), {
    name: 'resignMultiplayer',
    args: { gameId: id, requestId: `resign-${id}` },
  });
  await pass(MINUTE);
}

async function exportYearOfPlay({ s, pass, take }: MeteredApp) {
  await s.apply(startSpace, 'alice');
  await s.apply(pickGame, 'alice', 'chess');
  await s.apply(openGameChoice, 'alice', 'history');
  await pass(5_000);
  take();
  const ui = await s.read(actorUi, 'alice');
  await ui.get('history-menu').tap();
  await ui.get('history-prepare').tap();
  const download = ui.get('history-download');
  await download.expect.visible();
  expect(await download.attribute('download')).toBe('chess-history.pgn');
  const matchesThisVisit = 2;
  expect(await ui.get('history-download-summary').text()).toContain(
    String(MATCHES_IN_A_YEAR + matchesThisVisit)
  );
  expect(take()).toEqual({
    requests: 0,
    statements: 0,
    looks: 0,
    sentBytes: 0,
    onlineReports: 0,
  });
}

test('an online match costs what the cost model plans, also after a year of them', async () => {
  await using app = await openMeteredApp();
  const { s, pass, take } = app;
  for (const person of PEOPLE) await aMemberArrives(app, person);
  for (const person of PEOPLE)
    await s.apply(seekGameOpponentInLocalSpace, person, 'chess', '5+0');
  await playAMatch(app);

  for (const person of PEOPLE) {
    const player = String(await s.read(playerIdOf, person));
    await s.read((world) => seedAYearOfPlay(world, player, 'matches'));
  }
  take();
  for (const person of PEOPLE) await s.apply(restartApp, person);
  await pass(6 * MINUTE);
  expect(take().sentBytes).toBeGreaterThan(450_000);
  for (const person of PEOPLE) {
    await s.apply(press, person, 'multiplayer-find');
    await pass(2_000);
  }
  await playAMatch(app);
  expectPlanned('onlineMatch', take(), { people: 2, onlineReports: 6 });
  expect(
    await s.read(({ harness }) =>
      harness.serverSql.sqlClient.query<{ readonly n: string }>(
        sql`SELECT count(*)::text AS n FROM spaces`
      )
    )
  ).toEqual([{ n: '0' }]);
  expect(
    await s.read(({ harness }) =>
      harness.roomNode.listTopics().filter((name) => name.startsWith('space:'))
    )
  ).toEqual([]);

  await s.apply(restartApp, 'alice');
  await pass(6 * MINUTE);
  const firstOpen = take();
  expectPlanned('openAfterPlay', firstOpen, { onlineReports: 3 });

  await s.apply(restartApp, 'bob');
  await pass(6 * MINUTE);
  take();
  await s.apply(restartApp, 'alice');
  await pass(6 * MINUTE);
  const reopened = take();
  expect(reopened.requests).toBeLessThanOrEqual(1);
  expect(reopened.onlineReports).toBeLessThanOrEqual(3);
  expect(reopened.statements).toBeLessThanOrEqual(reopened.onlineReports * 3);
  expect(reopened.sentBytes).toBeLessThanOrEqual(firstOpen.sentBytes);

  await exportYearOfPlay(app);
}, 240_000);
