import { expect, test } from 'bun:test';
import { gameHistoryReviewPosition } from '@libs/game-session-harness-ts/game-history-review';
import {
  goBackInGame,
  pickGame,
} from '@libs/game-session-harness-ts/game-navigation';
import { playRemainingGameSessionMoves } from '@libs/game-session-harness-ts/game-session-lineup';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { attemptGoBackToGameChoice } from '@libs/game-session-harness-ts/space-game-choice';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { joinViaLink, startSpace } from '@libs/spaces-harness-ts/space-actions';
import { readSpaceLink } from '@libs/spaces-harness-ts/spaces-ui-reads';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';

async function tournaments(s: OpenHarness, actor: string) {
  await s.read(bringToFront, actor);
  const ui = await s.read(actorUi, actor);
  await ui.get(Handles.gameChoice('tournaments')).tap();
  return ui;
}

async function switchGame(s: OpenHarness) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  const link = present(await s.read(readSpaceLink, 'alice'), 'space');
  for (const actor of ['bob', 'carol']) {
    await s.apply(signInWithGoogle, actor);
    await s.apply(joinViaLink, actor, link);
  }
  await s.apply(pickGame, 'alice', 'chess');
  const alice = await tournaments(s, 'alice');
  await alice.get('tournament-create').tap();
  await alice.get('tournament-registration').expect.visible();
  await s.apply(attemptGoBackToGameChoice, 'alice', 'chess');
  await s.apply(pickGame, 'alice', 'connect-four');
}

async function pair(
  s: OpenHarness,
  alice: Awaited<ReturnType<typeof actorUi>>
) {
  await alice.get('tournament-registration').expect.visible();
  await alice.get('tournament-create').expect.hidden();
  await s.read(bringToFront, 'bob');
  const bob = await s.read(actorUi, 'bob');
  await bob.get('tournament-join').tap();
  await bob.get('tournament-leave').expect.visible();
  await s.read(bringToFront, 'alice');
  await alice.get('tournament-start').tap();
  await alice.get('tournament-pairing').tap();
  await s.read(bringToFront, 'bob');
  await bob.get('game-session-black-accept').tap();
  await bob.get('game-session-ready').tap();
  await s.read(bringToFront, 'alice');
  await alice.get('game-session-ready').tap();
  await alice.get('game-session-start').tap();
  await alice.get('game-session-board').expect.visible();
}

async function startSecondTournament(s: OpenHarness) {
  await s.apply(attemptGoBackToGameChoice, 'alice', 'connect-four');
  await s.apply(pickGame, 'alice', 'connect-four');
  const alice = await tournaments(s, 'alice');
  await alice.get('tournament-close').tap();
  await alice.get('tournament-confirm').tap();
  await alice.get('tournament-create').tap();
  await pair(s, alice);
  const second = await s.read(gameSessionView, 'alice');
  const discs = turnConformanceGameOf(
    { id: 'connect-four' },
    'next tournament'
  );
  expect(second.displayFen).toBe(discs.shared.turnGame.rules.initial());
  expect(second.current?.tournamentId).toBeDefined();
  return second;
}

test('the Connect Four menu opens the space’s Chess tournament for registration, live viewing and archived replay', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const chess = turnConformanceGameOf({ id: 'chess' }, 'cross-game tournament');
  const line = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
  const at = (ply: number) => chess.shared.turnGame.rules.replay(line, ply);
  await switchGame(s);
  await pair(s, await tournaments(s, 'alice'));
  await s.apply(
    playRemainingGameSessionMoves,
    'alice',
    'bob',
    line.slice(0, 1)
  );
  await s.apply(goBackInGame, 'carol');
  const carol = await tournaments(s, 'carol');
  await carol.get('tournament-watch').tap();
  await carol.get('game-session-board').expect.visible();
  const watching = await s.read(gameSessionView, 'carol');
  expect(watching.mySide).toBeNull();
  expect(watching.current?.tournamentId).toBeDefined();
  expect(watching.displayFen).toBe(at(1));
  await s.apply(playRemainingGameSessionMoves, 'alice', 'bob', line.slice(1));
  expect((await s.read(gameSessionView, 'carol')).displayFen).toBe(at(4));

  const second = await startSecondTournament(s);
  expect(second.current?.tournamentId).not.toBe(watching.current?.tournamentId);
  await s.apply(goBackInGame, 'carol');
  await tournaments(s, 'carol');
  await carol.get('tournament-watch').expect.visible();
  await carol.get('tournament-archive').tap();
  await carol.get('tournament-watch').expect.hidden();
  await carol.get('tournament-fixture').tap();
  await carol.get('game-history-review-move').expect.visible();
  expect(await s.read(gameHistoryReviewPosition, 'carol')).toBe(at(4));
  if (await carol.get('companion-review-report').isVisible())
    await carol.key('escape');
  await carol.get('game-history-review-first').tap();
  expect(await s.read(gameHistoryReviewPosition, 'carol')).toBe(at(0));
  await s.apply(goBackInGame, 'carol');
  await carol.get('tournament-fixture').expect.visible();
  await s.apply(goBackInGame, 'carol');
  await carol.get('tournament-watch').expect.visible();
  await carol.get('tournament-fixture').expect.hidden();
  await carol.get('tournament-watch').tap();
  await carol.get('game-session-board').expect.visible();
  const resumed = await s.read(gameSessionView, 'carol');
  expect(resumed.current?.id).toBe(second.current?.id);
  expect(resumed.displayFen).toBe(second.displayFen);
}, 120_000);
