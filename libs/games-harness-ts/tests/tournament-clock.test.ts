import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import {
  establishGameSession,
  playRemainingGameSessionMoves,
} from '@libs/game-session-harness-ts/game-session-lineup';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { nameEveryoneSeesOf } from '@libs/profile-harness-ts/profile-ui-reads';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';

const clock = { minutes: 3, increment: 2 };

async function openTournament(s: OpenHarness, actor: string) {
  await s.read(bringToFront, actor);
  await s.apply(openGameHistory, actor);
  const ui = await s.read(actorUi, actor);
  await ui.get('game-history-tournaments').tap();
  return ui;
}

async function registerAndPair(s: OpenHarness) {
  const alice = await openTournament(s, 'alice');
  await alice.get('tournament-time-3+2').tap();
  await alice.get('tournament-create').tap();
  await alice.get('tournament-registration').expect.visible();
  await alice.get('tournament-clock').expect.text('3+2', { exact: false });
  const bob = await openTournament(s, 'bob');
  await bob.get('tournament-clock').expect.text('3+2', { exact: false });
  await bob.get('tournament-join').tap();
  await bob.get('tournament-leave').expect.visible();
  await s.read(bringToFront, 'alice');
  await alice.get('tournament-start').wait('enabled');
  await alice.get('tournament-start').tap();
  await alice.get('tournament-status').expect.text('0/1', { exact: false });
  await alice.get('tournament-clock').expect.text('3+2', { exact: false });
  await s.read(bringToFront, 'bob');
  await bob.get('tournament-status').expect.text('0/1', { exact: false });
  await bob.get('tournament-clock').expect.text('3+2', { exact: false });
  await s.read(bringToFront, 'alice');
  await alice.get('tournament-pairing').tap();
  await s.read(bringToFront, 'bob');
  await bob.get('game-session-black-invitation').expect.visible();
  expect((await s.read(gameSessionView, 'bob')).current).toMatchObject({
    status: 'configuring',
    ...clock,
  });
  await bob.get('game-session-black-accept').tap();
  await bob.get('game-session-ready').tap();
  await s.read(bringToFront, 'alice');
  await alice.get('game-session-ready').tap();
  await alice.get('game-session-start').tap();
  await alice.get('game-session-board').expect.visible();
}

test('a Chess tournament carries 3+2 from registration through the paired game and its scored result', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const chess = turnConformanceGameOf({ id: 'chess' }, 'timed tournament');
  const moves = chess.fixtures.firstSideVictory;
  await s.apply(establishGameSession, 'chess', {
    moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4'],
  });
  const winner = present(await s.read(nameEveryoneSeesOf, 'alice'), 'Alice');
  await registerAndPair(s);
  const live = present(
    (await s.read(gameSessionView, 'alice')).current,
    'game'
  );
  expect(live.tournamentId).toBeDefined();
  expect(live).toMatchObject({
    status: 'active',
    ...clock,
    remaining: { white: 180_000, black: 180_000 },
  });
  await s.advanceTime(4000);
  await s.apply(
    playRemainingGameSessionMoves,
    'alice',
    'bob',
    moves.slice(0, 1)
  );
  const reply = present(
    (await s.read(gameSessionView, 'bob')).current,
    'reply'
  );
  const elapsed =
    present(reply.turnStartedAt, 'Black to move') -
    present(live.turnStartedAt, 'White to move');
  expect(elapsed).toBeGreaterThanOrEqual(4000);
  expect(reply.remaining.white).toBe(180_000 - elapsed + 2000);
  expect(reply.remaining.black).toBe(180_000);
  await s.apply(playRemainingGameSessionMoves, 'alice', 'bob', moves.slice(1));
  expect((await s.read(gameSessionView, 'bob')).current).toMatchObject({
    id: live.id,
    ...clock,
    status: 'completed',
    outcome: 'white wins by checkmate',
  });
  const bob = await openTournament(s, 'bob');
  await bob.get('tournament-status').expect.text('1/1', { exact: false });
  await bob.get('tournament-standing').expect.text(winner, { exact: false });
  await bob
    .get('tournament-standing')
    .expect.text('3 points', { exact: false });
}, 120_000);
