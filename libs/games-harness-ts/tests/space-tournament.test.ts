import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import { gameHistoryReviewPosition } from '@libs/game-session-harness-ts/game-history-review';
import {
  establishGameSession,
  playRemainingGameSessionMoves,
} from '@libs/game-session-harness-ts/game-session-lineup';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import {
  playedRulesOf,
  publicPosition,
} from '@libs/game-session-harness-ts/played-rules';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { nameEveryoneSeesOf } from '@libs/profile-harness-ts/profile-ui-reads';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';

async function openTournament(s: OpenHarness, actor: string) {
  await s.read(bringToFront, actor);
  await s.apply(openGameHistory, actor);
  const ui = await s.read(actorUi, actor);
  await ui.get('game-history-tournaments').tap();
  return ui;
}

async function playAliceWin(
  s: OpenHarness,
  side: 'white' | 'black',
  moves: readonly string[]
) {
  await s.read(bringToFront, 'bob');
  const bob = await s.read(actorUi, 'bob');
  await bob.get('game-session-ready').tap();
  await s.read(bringToFront, 'alice');
  const alice = await s.read(actorUi, 'alice');
  await alice.get('game-session-ready').tap();
  await alice.get('game-session-start').tap();
  await alice.get('game-session-board').expect.visible();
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
  const foolsMate = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
  const final = publicPosition(
    playedRulesOf(chess).replay(scored, scored.length)
  );

  await s.apply(establishGameSession, 'chess', { moves: foolsMate });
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
  await playAliceWin(s, 'white', scored);

  await alice.get('game-session-rematch').tap();
  await playAliceWin(s, 'black', foolsMate);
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
