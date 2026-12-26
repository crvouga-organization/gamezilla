import { expect, test } from 'bun:test';
import {
  establishGameSession,
  playRemainingGameSessionMoves,
} from '@product/game-session-harness/game-session-lineup';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { nameEveryoneSeesOf } from '@product/profile-harness/profile-ui-reads';
import { bringToFront } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';
import { FOOLS_MATE } from './tournament-chess';
import { acceptAndStart, openTournament } from './tournament-ui';

// regression: nightly-tournament-clock-spaced-label
const clock = { minutes: 3, increment: 2 };

async function registerAndPair(s: OpenHarness) {
  const alice = await openTournament(s, 'alice');
  await alice.get('tournament-settings').tap();
  await alice.get('tournament-time').tap();
  await alice.get('tournament-time-3+2').tap();
  await alice.get('tournament-create').tap();
  await alice.get('tournament-registration').expect.visible();
  await alice.get('tournament-clock').expect.text('3 + 2', { exact: false });
  const bob = await openTournament(s, 'bob');
  await bob.get('tournament-clock').expect.text('3 + 2', { exact: false });
  await bob.get('tournament-join').tap();
  await bob.get('tournament-leave').expect.visible();
  await s.read(bringToFront, 'alice');
  await alice.get('tournament-start').wait('enabled');
  await alice.get('tournament-start').tap();
  await alice.get('tournament-status').expect.text('0/1', { exact: false });
  await alice.get('tournament-clock').expect.text('3 + 2', { exact: false });
  await s.read(bringToFront, 'bob');
  await bob.get('tournament-status').expect.text('0/1', { exact: false });
  await bob.get('tournament-clock').expect.text('3 + 2', { exact: false });
  await s.read(bringToFront, 'alice');
  await alice.get('tournament-pairing').tap();
  await s.read(bringToFront, 'bob');
  await bob.get('game-session-black-invitation').expect.visible();
  expect((await s.read(gameSessionView, 'bob')).current).toMatchObject({
    status: 'configuring',
    ...clock,
  });
  await acceptAndStart(s);
}

test('a Chess tournament carries 3+2 from registration through the paired game and its scored result', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const chess = turnConformanceGameOf({ id: 'chess' }, 'timed tournament');
  const moves = chess.fixtures.firstSideVictory;
  await s.apply(establishGameSession, 'chess', {
    moves: FOOLS_MATE,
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
