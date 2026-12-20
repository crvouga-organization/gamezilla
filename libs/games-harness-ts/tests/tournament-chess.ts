import { expect } from 'bun:test';
import { openGameSessions } from '@libs/game-session-harness-ts/game-navigation';
import { readGameSessionTime } from '@libs/game-session-harness-ts/game-session-clocks';
import {
  joinGameSessions,
  playRemainingGameSessionMoves,
} from '@libs/game-session-harness-ts/game-session-lineup';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { nameEveryoneSeesOf } from '@libs/profile-harness-ts/profile-ui-reads';
import { startSpace } from '@libs/spaces-harness-ts/space-actions';
import { readSpaceLink } from '@libs/spaces-harness-ts/spaces-ui-reads';
import type { Driver } from '@pkgs/ui-testing-root-shared-ts/driver';
import { present } from './present-value';
import { acceptAndStart, openTournament } from './tournament-ui';

export const FOOLS_MATE = ['f2f3', 'e7e5', 'g2g4', 'd8h4'] as const;

export async function openChessSpace(
  s: OpenHarness,
  guests: readonly string[]
) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  const link = present(await s.read(readSpaceLink, 'alice'), 'space link');
  await s.apply(openGameSessions, 'alice', 'chess');
  for (const actor of guests)
    await s.apply(joinGameSessions, 'chess', 'alice', actor);
  return link;
}

export async function playFirstFixture(s: OpenHarness, alice: Driver) {
  await alice.get('tournament-pairing').tap();
  await acceptAndStart(s);
  await s.apply(playRemainingGameSessionMoves, 'alice', 'bob', FOOLS_MATE);
  const game = present(
    (await s.read(gameSessionView, 'bob')).current,
    'fixture'
  );
  expect(game.tournamentId).toBeDefined();
  expect(game.outcome).toBe('black wins by checkmate');
  return game;
}

export async function playArenaGame(s: OpenHarness) {
  const link = await openChessSpace(s, ['bob']);
  const alice = await openTournament(s, 'alice');
  await alice.get('tournament-format-arena').tap();
  await alice.get('tournament-duration-5').tap();
  await alice.get('tournament-create').tap();
  await alice.get('tournament-registration').expect.visible();
  const bob = await openTournament(s, 'bob');
  await bob.get('tournament-join').tap();
  await bob.get('tournament-leave').expect.visible();
  await bob.get('tournament-arena-pause').expect.hidden();
  await s.read(bringToFront, 'alice');
  await alice.get('tournament-start').tap();
  const deadline = (await s.read(readGameSessionTime)) + 5 * 60_000;
  const game = await playFirstFixture(s, alice);
  const winner = present(await s.read(nameEveryoneSeesOf, 'bob'), 'winner');
  return { link, deadline, winner, fen: game.fen };
}

export async function expectLeader(ui: Driver, name: string) {
  const leader = ui.get('tournament-standing');
  await leader.expect.text(`#1 · ${name}`, { exact: false });
  await leader.expect.text('3 points', { exact: false });
  await ui
    .get('tournament-fixture')
    .expect.text(`Won by ${name}`, { exact: false });
}
