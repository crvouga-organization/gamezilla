import '@product/test-world-harness/preload';

import { expect, spyOn, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { DOORBELL_PATH } from '@product/app-module-shared/doorbell';
import { chessBoardSquareTestId } from '@product/chess-board-core-shared/probe';
import { multiplayerBoardShown } from '@product/game-matchmaking-harness/multiplayer-board';
import { seekGameOpponentInLocalSpace } from '@product/game-matchmaking-harness/opponent-seeking';
import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { actionUsage } from '@product/infra-cost-shared/infra-cost-actions';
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
  const board = await s.read((world) => multiplayerBoardShown(world, 'alice'));
  expect(board.gameId).toBeTruthy();
  const [white, black] = board.canMove ? PEOPLE : PEOPLE.toReversed();
  for (const [place, move] of EIGHT_MOVES.entries()) {
    const mover = place % 2 === 0 ? white : black;
    await s.apply(moveOnTheBoard, String(mover), move);
    await boardsAt(place + 1);
    await pass(5_000);
  }
  await s.apply(press, String(black), 'multiplayer-resign');
  await s.apply(press, String(black), 'multiplayer-confirm');
  await pass(MINUTE);
}

async function measureRoomCalls(app: MeteredApp) {
  const { s, pass } = app;
  let mutations = 0;
  const rooms = await s.read(async ({ harness }) => {
    harness.loadBalancer.onRoute(({ path }) => {
      if (path === '/api/mutations') mutations++;
    });
    return harness.roomNode.services;
  });
  const calls = [
    spyOn(rooms, 'read'),
    spyOn(rooms, 'send'),
    spyOn(rooms, 'disconnect'),
    spyOn(rooms, 'sendAndDisconnect'),
  ];
  try {
    for (const person of PEOPLE) {
      await s.apply(press, person, 'multiplayer-stakes-rated');
      await s.apply(press, person, 'multiplayer-find');
      await pass(2_000);
    }
    await playAMatch(app);
    expect(mutations).toBe(PEOPLE.length + 1);
    expect(calls.map((call) => call.mock.calls.length)).toEqual([0, 3, 0, 0]);
    expect(calls.reduce((sum, call) => sum + call.mock.calls.length, 0)).toBe(
      actionUsage('onlineMatch', 'now').roomCalls * PEOPLE.length
    );
  } finally {
    for (const call of calls) call.mockRestore();
  }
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

async function measureRatedMatch(app: MeteredApp) {
  const { s, take } = app;
  const rows = async () => {
    const [counts] = await s.read(({ harness }) =>
      harness.serverSql.sqlClient.query<{
        readonly rated: number;
        readonly commands: number;
        readonly mutations: number;
        readonly archived: number;
      }>(
        sql`SELECT
          (SELECT count(*)::int FROM chess_multiplayer_games WHERE stakes = 'rated' AND outcome <> 'ongoing') AS rated,
          (SELECT count(*)::int FROM chess_multiplayer_commands) AS commands,
          (SELECT count(*)::int FROM sync_engine_mutations_applied) AS mutations,
          (SELECT count(*)::int FROM match_history WHERE ratings IS NOT NULL) AS archived`
      )
    );
    if (!counts) throw new Error('Expected match storage totals');
    return counts;
  };
  const before = await rows();
  take();
  await measureRoomCalls(app);
  const cost = take();
  expectPlanned('onlineMatch', cost, { people: 2, onlineReports: 4 });
  expect(cost.requests).toBe(4);
  expect(await rows()).toEqual({
    rated: before.rated + 1,
    commands: before.commands,
    mutations: before.mutations + 3,
    archived: before.archived + 1,
  });
  take();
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
  let rings = 0;
  await s.read(async ({ harness }) => {
    harness.loadBalancer.onRoute(({ path }) => {
      if (path === DOORBELL_PATH) rings++;
    });
  });
  for (const person of PEOPLE) await s.apply(restartApp, person);
  await pass(6 * MINUTE);
  expect(take().sentBytes).toBeGreaterThan(450_000);
  await measureRatedMatch(app);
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

  expect(rings).toBe(0);
  await exportYearOfPlay(app);
}, 240_000);
