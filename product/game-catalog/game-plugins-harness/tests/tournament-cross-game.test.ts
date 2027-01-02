import { expect, test } from 'bun:test';
import type { Driver } from '@platform/ui-testing-shared/driver';
import {
  goBackInGame,
  openSpaceMode,
} from '@product/game-session-harness/game-navigation';
import { gameHistoryReviewPosition } from '@product/game-session-harness/game-session-history';
import { playRemainingGameSessionMoves } from '@product/game-session-harness/game-session-lineup';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { attemptGoBackToGameChoice } from '@product/game-session-harness/space-game-choice';
import { startSpace } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { bringToFront } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { dismissReviewReport } from './open-replay';
import { present } from './present-value';
import { FOOLS_MATE } from './tournament-chess';
import {
  acceptAndStart,
  joinTournamentSpace,
  openTournamentMenu,
} from './tournament-ui';

async function switchGame(s: OpenHarness) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  const link = present(await s.read(readSpaceLink, 'alice'), 'space');
  for (const actor of ['bob', 'carol'])
    await joinTournamentSpace(s, actor, link);
  await s.apply(openSpaceMode, 'alice', 'tournaments', 'chess');
  const alice = await s.read(actorUi, 'alice');
  await alice.get('tournament-create').tap();
  await alice.get('tournament-registration').expect.visible();
  await s.apply(attemptGoBackToGameChoice, 'alice', 'chess');
  await s.apply(openSpaceMode, 'alice', 'vs-human', 'connect-four');
  await s.apply(attemptGoBackToGameChoice, 'alice', 'connect-four');
}

async function pair(s: OpenHarness, alice: Driver) {
  await alice.get('tournament-registration').expect.visible();
  await alice.get('tournament-create').expect.hidden();
  await s.read(bringToFront, 'bob');
  const bob = await s.read(actorUi, 'bob');
  await bob.get('tournament-join').tap();
  await bob.get('tournament-leave').expect.visible();
  await s.read(bringToFront, 'alice');
  await alice.get('tournament-start').tap();
  await alice.get('tournament-pairing').tap();
  await acceptAndStart(s);
}

async function startSecondTournament(s: OpenHarness) {
  await s.apply(attemptGoBackToGameChoice, 'alice', 'connect-four');
  await s.apply(openSpaceMode, 'alice', 'tournaments', 'connect-four');
  const alice = await s.read(actorUi, 'alice');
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
  const at = (ply: number) =>
    chess.shared.turnGame.rules.replay(FOOLS_MATE, ply);
  await switchGame(s);
  await pair(s, await openTournamentMenu(s, 'alice'));
  await s.apply(
    playRemainingGameSessionMoves,
    'alice',
    'bob',
    FOOLS_MATE.slice(0, 1)
  );
  await s.apply(goBackInGame, 'carol');
  const carol = await openTournamentMenu(s, 'carol');
  await carol.get('tournament-watch').tap();
  await carol.get('game-session-board').expect.visible();
  const watching = await s.read(gameSessionView, 'carol');
  expect(watching.mySide).toBeNull();
  expect(watching.current?.tournamentId).toBeDefined();
  expect(watching.displayFen).toBe(at(1));
  await s.apply(
    playRemainingGameSessionMoves,
    'alice',
    'bob',
    FOOLS_MATE.slice(1)
  );
  expect((await s.read(gameSessionView, 'carol')).displayFen).toBe(at(4));

  const second = await startSecondTournament(s);
  expect(second.current?.tournamentId).not.toBe(watching.current?.tournamentId);
  await s.apply(goBackInGame, 'carol');
  await openTournamentMenu(s, 'carol');
  await carol.get('tournament-watch').expect.visible();
  await carol.get('tournament-archive').tap();
  await carol.get('tournament-watch').expect.hidden();
  await carol.get('tournament-fixture').tap();
  await carol.get('game-history-review-move').expect.visible();
  expect(await s.read(gameHistoryReviewPosition, 'carol')).toBe(at(4));
  await dismissReviewReport(carol);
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
