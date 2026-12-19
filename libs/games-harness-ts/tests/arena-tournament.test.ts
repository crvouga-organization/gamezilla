import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import { gameHistoryReviewPosition } from '@libs/game-session-harness-ts/game-history-review';
import { pickGame } from '@libs/game-session-harness-ts/game-navigation';
import { readGameSessionTime } from '@libs/game-session-harness-ts/game-session-clocks';
import { playRemainingGameSessionMoves } from '@libs/game-session-harness-ts/game-session-lineup';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { nameEveryoneSeesOf } from '@libs/profile-harness-ts/profile-ui-reads';
import { joinViaLink, startSpace } from '@libs/spaces-harness-ts/space-actions';
import { readSpaceLink } from '@libs/spaces-harness-ts/spaces-ui-reads';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';

async function startArena(s: OpenHarness) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  const link = present(await s.read(readSpaceLink, 'alice'), 'space link');
  await s.apply(pickGame, 'alice', 'chess');
  const alice = await s.read(actorUi, 'alice');
  await alice.get(Handles.gameChoice('tournaments')).tap();
  await alice.get('tournament-format-arena').tap();
  expect(
    await alice.get('tournament-duration-15').attribute('aria-checked')
  ).toBe('true');
  await alice.get('tournament-duration-5').tap();
  await alice.get('tournament-create').tap();
  await alice.get('tournament-registration').expect.visible();

  await s.apply(signInWithGoogle, 'bob');
  await s.apply(joinViaLink, 'bob', link);
  const bob = await s.read(actorUi, 'bob');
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

  await s.read(bringToFront, 'bob');
  await bob.get('game-session-black-accept').tap();
  await bob.get('game-session-ready').tap();
  await s.read(bringToFront, 'alice');
  await alice.get('game-session-ready').tap();
  await alice.get('game-session-start').tap();
  await alice.get('game-session-board').expect.visible();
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

  await s.apply(openGameHistory, 'alice');
  await alice.get('game-history-tournaments').tap();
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

  await s.read(bringToFront, 'bob');
  await s.apply(openGameHistory, 'bob');
  await bob.get('game-history-tournaments').tap();
  await bob.get('tournament-archive').tap();
  const leader = bob.get('tournament-standing');
  await leader.expect.text(aliceName, { exact: false });
  await leader.expect.text('3 points', { exact: false });
  await bob.get('tournament-fixture').tap();
  await bob.get('game-history-review-move').expect.visible();
  expect(await s.read(gameHistoryReviewPosition, 'bob')).toBe(game.fen);
}, 120_000);
