import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import { APP_COMPOSITION } from '@product/app-shell-harness/app-composition';
import { moveMultiplayerPieceWithKeyboard } from '@product/chess-root-harness/chess-multiplayer-board';
import { multiplayerBoardShown } from '@product/game-matchmaking-harness/multiplayer-board';
import { storedMultiplayerSnapshot } from '@product/game-matchmaking-harness/multiplayer-reads';
import { seekGameOpponentInLocalSpace } from '@product/game-matchmaking-harness/opponent-seeking';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import {
  type OpenHarness,
  openHarness,
} from '@product/test-world-harness/open-harness';
import { press } from './action-meter';
import { EIGHT_MOVES } from './eight-moves';
import { MUTATIONS } from './online-search-admission-helpers';

const system = defineProductSystem(APP_COMPOSITION, { inProcessPubSub: {} });
const players = ['alice', 'bob'] as const;

async function bothBoardsAt(s: OpenHarness, revision: number) {
  for (const player of players)
    await s.until((world) => multiplayerBoardShown(world, player), {
      maxMs: 15_000,
      pred: (board) => board.revision === revision,
    });
  await s.advanceTime(1000);
  await s.read(({ session }) => session.waitForIdle());
}

async function playOpening(s: OpenHarness, moves: readonly string[]) {
  for (const player of players) {
    await s.apply(signInWithGoogle, player);
    await s.advanceTime(5000);
  }
  for (const player of players)
    await s.apply(seekGameOpponentInLocalSpace, player, 'chess', '5+0');
  await bothBoardsAt(s, 0);
  const alice = await s.read(multiplayerBoardShown, 'alice');
  const [white, black] = alice.canMove ? players : (['bob', 'alice'] as const);
  const gameId = present(alice.gameId, 'the shared chess game');
  expect(await s.read(multiplayerBoardShown, 'bob')).toMatchObject({
    gameId,
    canMove: !alice.canMove,
  });
  for (const [ply, move] of moves.entries()) {
    const mover = ply % 2 === 0 ? white : black;
    await s.apply(moveMultiplayerPieceWithKeyboard, mover, move);
    await bothBoardsAt(s, ply + 1);
  }
  return { white, black, gameId };
}

async function preparations(s: OpenHarness, owner: string) {
  const db = await s.read(({ harness }) => harness.serverSql.sqlClient);
  return db.query(sql<{ id: string }>`SELECT id FROM matchmaking_requests
    WHERE owner_id = ${owner} AND kind = 'prepare' AND deleted_at IS NULL`);
}

async function searches(s: OpenHarness) {
  const db = await s.read(({ harness }) => harness.serverSql.sqlClient);
  return db.query(sql<{
    owner_id: string;
    standing: string;
    match_id: string | null;
    time_control: string;
  }>`SELECT owner_id, standing, match_id, time_control
    FROM chess_opponent_searches WHERE deleted_at IS NULL ORDER BY standing`);
}

async function expectStoredGame(
  s: OpenHarness,
  id: string,
  outcome: string,
  revision: number
) {
  expect((await s.read(storedMultiplayerSnapshot)).games).toMatchObject([
    { id, outcome, revision },
  ]);
}

async function requestNewOpponent(
  s: OpenHarness,
  player: string,
  ownerId: string
) {
  const ui = await s.read(actorUi, player);
  const before = await preparations(s, ownerId);
  await s.apply(press, player, 'multiplayer-new-opponent');
  await s.advanceTime(1100);
  expect(await ui.get('multiplayer-waiting').isVisible()).toBe(true);
  expect(await ui.get('multiplayer-command-denial').isVisible()).toBe(false);
  expect(await ui.get('multiplayer-error').isVisible()).toBe(false);
  expect(await preparations(s, ownerId)).toHaveLength(before.length + 1);
}

test.each(['resignation', 'checkmate'] as const)(
  'New opponent after %s works while both players’ final uploads are held',
  async (ending) => {
    await using s = await openHarness(system, { mode: 'fast', seed: 1 });
    const resign = ending === 'resignation';
    const moves = resign
      ? EIGHT_MOVES.slice(0, 4).map((move) => move.join(''))
      : ['f2f3', 'e7e5', 'g2g4'];
    const { white, black, gameId } = await playOpening(s, moves);
    const outcome = resign ? 'white' : 'black';
    const revision = moves.length + 1;
    const viewer = await s.read(actorUi, white);
    const newOpponent = viewer.get('multiplayer-new-opponent');
    const { games } = await s.read(storedMultiplayerSnapshot);
    const game = present(games[0], 'the original game');
    const net = await s.read(({ harness }) => harness.net);
    const blackUpload = net.holdHttp(black, MUTATIONS, { admitted: true });
    const whiteUpload = net.holdHttp(white, MUTATIONS, { admitted: true });
    try {
      if (resign) {
        await s.apply(press, black, 'multiplayer-resign');
        await s.apply(press, black, 'multiplayer-confirm');
      } else await s.apply(moveMultiplayerPieceWithKeyboard, black, 'd8h4');
      await s.advanceTime(380);
      if (!(await newOpponent.isVisible())) await s.advanceTime(1600);
      expect(blackUpload.requestsStarted()).toBeGreaterThan(0);
      expect(whiteUpload.requestsStarted()).toBeGreaterThan(0);
      for (const player of players)
        expect(await s.read(multiplayerBoardShown, player)).toMatchObject({
          gameId,
          outcome,
          revision,
        });
      expect(await newOpponent.isVisible()).toBe(true);
      await expectStoredGame(s, gameId, 'ongoing', 0);
      await requestNewOpponent(s, white, game.white_id);
      await expectStoredGame(s, gameId, 'ongoing', 0);
      expect(await searches(s)).toMatchObject([
        { standing: 'matched', match_id: gameId },
        { standing: 'matched', match_id: gameId },
      ]);
    } finally {
      net.releaseHttp(white, MUTATIONS);
      net.releaseHttp(black, MUTATIONS);
    }
    await s.advanceTime(1500);
    await expectStoredGame(s, gameId, outcome, revision);
    expect(await searches(s)).toMatchObject([
      { owner_id: game.black_id, standing: 'matched', match_id: gameId },
      { owner_id: game.white_id, standing: 'waiting', time_control: '5+0' },
    ]);
    expect(await viewer.get('multiplayer-waiting').isVisible()).toBe(true);
  },
  120_000
);
