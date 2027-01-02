import { expect } from 'bun:test';
import { goBackInGame } from '@product/game-session-harness/game-navigation';
import { gameHistoryReviewPosition } from '@product/game-session-harness/game-session-history';
import { playRemainingGameSessionMoves } from '@product/game-session-harness/game-session-lineup';
import { nameEveryoneSeesOf } from '@product/profile-harness/identity-reads';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import { bringToFront } from '@product/test-world-harness/observations';
import { dismissReviewReport } from '../open-replay';
import { present } from '../present-value';
import {
  confirmReady,
  hostTournament,
  joinTournamentSpace,
  openTournament,
} from '../tournament-ui';
import { choose } from './game-session-set-up-world';
import { before, rememberGameSession, turnGameOf } from './game-world';

Given('Alice and Bob are paired in a round robin tournament', async (w) => {
  const { alice, link } = await hostTournament(w.s, turnGameOf(w).shared.id);
  await alice.get('tournament-create').tap();
  await alice.get('tournament-registration').expect.visible();
  const bob = await joinTournamentSpace(w.s, 'bob', link);
  await bob.get('tournament-join').tap();
  await bob.get('tournament-leave').expect.visible();
  await w.s.read(bringToFront, 'alice');
  await alice.get('tournament-start').wait('enabled');
  await alice.get('tournament-start').tap();
  await alice.get('tournament-pairing').tap();
  await w.s.read(bringToFront, 'bob');
  await bob.get('game-session-black-accept').tap();
  await confirmReady(w.s, 'bob');
  await confirmReady(w.s, 'alice');
  await choose(w, 'alice', { operation: 'start' });
});

Given('Alice has won their only tournament game', async (w) => {
  const { setups, firstSideVictory } = turnGameOf(w).fixtures;
  for (const [actor, setup] of [
    ['alice', setups?.white],
    ['bob', setups?.black],
  ] as const) {
    if (setup !== undefined)
      await choose(w, actor, { operation: 'setup', setup });
  }
  await w.s.apply(
    playRemainingGameSessionMoves,
    'alice',
    'bob',
    firstSideVictory
  );
  await rememberGameSession(w);
  expect(before(w).current?.status).toBe('completed');
  expect(before(w).current?.tournamentId).toBeDefined();
});

When('Alice archives the completed tournament', async (w) => {
  const alice = await openTournament(w.s, 'alice');
  await alice.get('tournament-close').expect.text('Archive tournament');
  await alice.get('tournament-close').tap();
  await alice.get('tournament-confirm').tap();
  await alice.get('tournament-archive').expect.visible();
});

Then(
  'Bob sees Alice in first place with three points from one game',
  async (w) => {
    const bob = await openTournament(w.s, 'bob');
    await bob.get('tournament-archive').tap();
    const name = present(await w.s.read(nameEveryoneSeesOf, 'alice'), 'winner');
    const leader = bob.get('tournament-standing');
    await leader.expect.text(`#1 · ${name}`, { exact: false });
    await leader.expect.text('1 game', { exact: false });
    await leader.expect.text('3 points', { exact: false });
    await bob
      .get('tournament-fixture')
      .expect.text(`Won by ${name}`, { exact: false });
  }
);

Then(
  'Bob can review the game from the opening to the win and return to the standings',
  async (w) => {
    const bob = await w.s.read(actorUi, 'bob');
    await bob.get('tournament-fixture').tap();
    await bob.get('game-history-review-move').expect.visible();
    const final = present(before(w).current, 'scored game').fen;
    expect(await w.s.read(gameHistoryReviewPosition, 'bob')).toBe(final);
    await dismissReviewReport(bob);
    await bob.get('game-history-review-first').tap();
    const opening = await w.s.read(gameHistoryReviewPosition, 'bob');
    expect(opening).toBeString();
    expect(opening).not.toBe(final);
    await bob.get('game-history-review-last').tap();
    expect(await w.s.read(gameHistoryReviewPosition, 'bob')).toBe(final);
    await w.s.apply(goBackInGame, 'bob');
    await bob.get('tournament-fixture').expect.visible();
    await bob
      .get('tournament-standing')
      .expect.text('3 points', { exact: false });
  }
);
