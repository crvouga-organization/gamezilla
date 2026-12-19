import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import {
  establishGameSession,
  playRemainingGameSessionMoves,
} from '@libs/game-session-harness-ts/game-session-lineup';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { attemptGameSession } from '@libs/game-session-harness-ts/game-session-ui';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { nameEveryoneSeesOf } from '@libs/profile-harness-ts/profile-ui-reads';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

async function openTournament(s: OpenHarness, actor: string) {
  await s.read(bringToFront, actor);
  await s.apply(openGameHistory, actor);
  const ui = await s.read(actorUi, actor);
  await ui.get('game-history-tournaments').tap();
  return ui;
}

async function startGame(s: OpenHarness) {
  await s.read(bringToFront, 'bob');
  const bob = await s.read(actorUi, 'bob');
  await bob.get('game-session-ready').tap();
  await s.read(bringToFront, 'alice');
  const alice = await s.read(actorUi, 'alice');
  await alice.get('game-session-ready').tap();
  await alice.get('game-session-start').tap();
  await alice.get('game-session-board').expect.visible();
}

async function startFixture(s: OpenHarness) {
  const alice = await openTournament(s, 'alice');
  await alice.get('tournament-create').tap();
  const bob = await openTournament(s, 'bob');
  await bob.get('tournament-join').tap();
  await bob.get('tournament-leave').expect.visible();
  await s.read(bringToFront, 'alice');
  await alice.get('tournament-start').wait('enabled');
  await alice.get('tournament-start').tap();
  await alice.get('tournament-pairing').tap();
  await s.read(bringToFront, 'bob');
  await bob.get('game-session-black-accept').tap();
  await startGame(s);
  return alice;
}

async function cancelOrdinaryGame(s: OpenHarness, opening: string[]) {
  await s.apply(establishGameSession, 'chess', {
    watchers: ['carol'],
    moves: opening,
  });
  await s.apply(attemptGameSession, 'alice', { operation: 'cancel' });
  expect((await s.read(gameSessionView, 'alice')).current?.status).toBe(
    'cancelled'
  );
}

test('a host cannot cancel a live Chess fixture, a spectator can reopen it and only the fixture scores', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const mate = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
  const opening = mate.slice(0, 1);
  await cancelOrdinaryGame(s, opening);
  const winner = present(await s.read(nameEveryoneSeesOf, 'bob'), 'Bob’s name');
  const alice = await startFixture(s);

  await s.apply(playRemainingGameSessionMoves, 'alice', 'bob', opening);
  const live = present(
    (await s.read(gameSessionView, 'alice')).current,
    'live game'
  );
  expect(live.tournamentId).toBeDefined();
  await s.apply(attemptGameSession, 'alice', { operation: 'cancel' });
  const refused = await s.read(gameSessionView, 'alice');
  expect(refused.error).toBe('resign instead');
  expect(refused.current).toEqual(live);
  await alice.get('game-session-commands').tap();
  await alice.get('game-session-resign').expect.visible();
  await alice.get('game-session-cancel').expect.hidden();
  await alice.get('game-session-resume').tap();

  const carol = await openTournament(s, 'carol');
  await carol.get('tournament-status').expect.text('0/1', { exact: false });
  await carol
    .get('tournament-standing')
    .expect.text('0 points', { exact: false });
  await carol.get('tournament-fixture').expect.hidden();
  await carol.get('tournament-watch').tap();
  await carol.get('game-session-board').expect.visible();
  const watching = await s.read(gameSessionView, 'carol');
  expect(watching.mySide).toBeNull();
  expect(watching.live).toBe(true);
  expect(watching.current?.id).toBe(live.id);
  expect(watching.displayFen).toBe(live.fen);

  await s.apply(playRemainingGameSessionMoves, 'alice', 'bob', mate.slice(1));
  const finished = await s.read(gameSessionView, 'carol');
  expect(finished.current).toMatchObject({
    id: live.id,
    outcome: 'black wins by checkmate',
  });

  await s.read(bringToFront, 'alice');
  await alice.get('game-session-rematch').tap();
  await startGame(s);
  await s.apply(playRemainingGameSessionMoves, 'bob', 'alice', mate);
  const rematch = await s.read(gameSessionView, 'alice');
  expect(rematch.current?.outcome).toBe('black wins by checkmate');
  expect(rematch.current?.tournamentId).toBeUndefined();
  expect(
    rematch.history
      .filter((game) => game.tournamentId === live.tournamentId)
      .map((game) => game.id)
  ).toEqual([live.id]);
  await openTournament(s, 'carol');
  await carol.get('tournament-status').expect.text('1/1', { exact: false });
  await carol.get('tournament-watch').expect.hidden();
  const leader = carol.get('tournament-standing');
  await leader.expect.text(winner, { exact: false });
  await leader.expect.text('1 game', { exact: false });
  await leader.expect.text('3 points', { exact: false });
}, 120_000);
