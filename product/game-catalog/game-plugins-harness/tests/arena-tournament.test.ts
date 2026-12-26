import { expect, test } from 'bun:test';
import { gameHistoryReviewPosition } from '@product/game-session-harness/game-history-review';
import { readGameSessionTime } from '@product/game-session-harness/game-session-clocks';
import { playRemainingGameSessionMoves } from '@product/game-session-harness/game-session-lineup';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { nameEveryoneSeesOf } from '@product/profile-harness/profile-ui-reads';
import { bringToFront } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';
import {
  acceptAndStart,
  hostTournament,
  joinTournamentSpace,
  openTournament,
} from './tournament-ui';

async function startArena(s: OpenHarness) {
  const { alice, link } = await hostTournament(s, 'chess');
  await alice.get('tournament-format').tap();
  await alice.get('tournament-format-arena').tap();
  expect(await alice.get('tournament-duration').attribute('data-value')).toBe(
    '15'
  );
  await alice.get('tournament-duration').tap();
  await alice.get('tournament-duration-5').tap();
  await alice.get('tournament-create').tap();
  await alice.get('tournament-registration').expect.visible();

  const bob = await joinTournamentSpace(s, 'bob', link);
  await bob.get('tournament-join').tap();
  await bob.get('tournament-leave').expect.visible();
  const aliceName = present(await s.read(nameEveryoneSeesOf, 'alice'), 'Alice');
  const bobName = present(await s.read(nameEveryoneSeesOf, 'bob'), 'Bob');
  await s.read(bringToFront, 'alice');
  await alice.get('tournament-start').wait('enabled');
  await alice.get('tournament-start').tap();
  const deadline = (await s.read(readGameSessionTime)) + 5 * 60_000;
  await alice
    .get('tournament-arena-time')
    .expect.text('5:00 remaining', { exact: false });
  return { alice, bob, aliceName, bobName, deadline };
}

test('a private Chess Arena reverses seats until time expires and keeps the game for review', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const { alice, bob, aliceName, bobName, deadline } = await startArena(s);
  const pairing = alice.get('tournament-pairing');
  await pairing.expect.text(`${aliceName} · ${bobName}`, { exact: false });
  await pairing.tap();

  await acceptAndStart(s);
  const chess = turnConformanceGameOf({ id: 'chess' }, 'arena tournament');
  await s.apply(
    playRemainingGameSessionMoves,
    'alice',
    'bob',
    chess.fixtures.firstSideVictory
  );
  const game = present(
    (await s.read(gameSessionView, 'alice')).current,
    'Arena game'
  );
  expect(game.outcome).toBe('white wins by checkmate');

  await openTournament(s, 'alice');
  await pairing.expect.text(`${bobName} · ${aliceName}`, { exact: false });
  await s.advanceTime(deadline - (await s.read(readGameSessionTime)) - 1000);
  await alice
    .get('tournament-arena-time')
    .expect.text('0:01 remaining', { exact: false });
  await pairing.expect.visible();
  await s.advanceTime(1000);
  await pairing.expect.hidden();
  await alice
    .get('tournament-status')
    .expect.text('Final standings', { exact: false });
  await alice.get('tournament-close').expect.text('Archive tournament');
  await alice.get('tournament-close').tap();
  await alice.get('tournament-confirm').tap();
  await alice.get('tournament-archive').expect.visible();

  await openTournament(s, 'bob');
  await bob.get('tournament-archive').tap();
  const leader = bob.get('tournament-standing');
  await leader.expect.text(aliceName, { exact: false });
  await leader.expect.text('3 points', { exact: false });
  await bob.get('tournament-fixture').tap();
  await bob.get('game-history-review-move').expect.visible();
  expect(await s.read(gameHistoryReviewPosition, 'bob')).toBe(game.fen);
}, 120_000);
