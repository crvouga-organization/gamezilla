import { expect, test } from 'bun:test';
import { gameHistoryReviewPosition } from '@libs/game-session-harness-ts/game-history-review';
import {
  establishGameSession,
  playRemainingGameSessionMoves,
} from '@libs/game-session-harness-ts/game-session-lineup';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { agreeToRematch } from '@libs/game-session-harness-ts/game-session-rematch-agreement';
import {
  playedRulesOf,
  publicPosition,
} from '@libs/game-session-harness-ts/played-rules';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { nameEveryoneSeesOf } from '@libs/profile-harness-ts/profile-ui-reads';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';
import { FOOLS_MATE } from './tournament-chess';
import { openTournament, readyAndStart } from './tournament-ui';

async function playAliceWin(
  s: OpenHarness,
  side: 'white' | 'black',
  moves: readonly string[]
) {
  const white = side === 'white' ? 'alice' : 'bob';
  const black = side === 'black' ? 'alice' : 'bob';
  await s.apply(playRemainingGameSessionMoves, white, black, moves);
  const result = await s.read(gameSessionView, 'alice');
  expect(result.current).toMatchObject({
    status: 'completed',
    mode: 'vs-human',
    outcome: `${side} wins by checkmate`,
  });
}

test('a private Chess tournament scores only the first game after Start and reopens its replay', async () => {
  await using s = await openConformanceHarness();
  const chess = turnConformanceGameOf({ id: 'chess' }, 'space tournament');
  const scored = chess.fixtures.firstSideVictory;
  const final = publicPosition(
    playedRulesOf(chess).replay(scored, scored.length)
  );

  await s.apply(establishGameSession, 'chess', { moves: FOOLS_MATE });
  const winner = present(
    await s.read(nameEveryoneSeesOf, 'alice'),
    'Alice’s name'
  );
  const alice = await openTournament(s, 'alice');
  await alice.get('tournament-create').tap();
  await alice
    .get('tournament-registration')
    .expect.text(winner, { exact: false });
  await alice.get('tournament-leave').expect.visible();
  const bob = await openTournament(s, 'bob');
  await bob.get('tournament-join').tap();
  await bob.get('tournament-leave').expect.visible();
  await bob.get('tournament-start').expect.hidden();
  await s.read(bringToFront, 'alice');
  await alice.get('tournament-start').wait('enabled');
  await alice.get('tournament-start').tap();
  await alice
    .get('tournament-standing')
    .expect.text('0 points', { exact: false });

  await alice.get('tournament-fixture').expect.hidden();
  const pairing = alice.get('tournament-pairing');
  await pairing.expect.text('Invite players and set up game', { exact: false });
  await pairing.tap();
  await s.read(bringToFront, 'bob');
  await bob.get('game-session-black-invitation').expect.visible();
  await bob.get('game-session-black-accept').tap();
  await readyAndStart(s);
  await playAliceWin(s, 'white', scored);

  await s.apply(agreeToRematch, 'alice', 'bob');
  await playAliceWin(s, 'black', FOOLS_MATE);
  await openTournament(s, 'alice');
  const leader = alice.get('tournament-standing');
  await leader.expect.text(winner, { exact: false });
  await leader.expect.text('3 points', { exact: false });
  await leader.expect.text('1 game', { exact: false });
  await alice.get('tournament-close').expect.text('Archive tournament');
  await alice.get('tournament-close').tap();
  await alice.get('tournament-confirm').tap();
  await alice.get('tournament-archive').expect.visible();

  await openTournament(s, 'bob');
  await bob.get('tournament-archive').tap();
  await bob.get('tournament-standing').expect.text(winner, { exact: false });
  await bob
    .get('tournament-standing')
    .expect.text('3 points', { exact: false });
  await bob.get('tournament-fixture').tap();
  await bob.get('game-history-review-move').expect.visible();
  expect(await s.read(gameHistoryReviewPosition, 'bob')).toBe(final);
}, 120_000);
