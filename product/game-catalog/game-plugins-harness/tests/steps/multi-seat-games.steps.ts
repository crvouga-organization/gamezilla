import { expect } from 'bun:test';
import { gameSides } from '@platform/turn-game-shared/game-rules';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { nameEveryoneSeesOf } from '@product/profile-harness/profile-ui-reads';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { Given, Then } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { present } from '../present-value';
import {
  chosen,
  current,
  identityOf,
  toldOf,
} from './game-session-set-up-world';
import { hostOf, setupGameSession, turnGameOf } from './game-world';
import { followsKnownLine, plyWithMover } from './known-line';
import { gameShownToOthers } from './secret-choices-world';

const PEOPLE = ['alice', 'bob', 'carol', 'dave'] as const;

async function toMove(w: HarnessWorld, seat: number): Promise<void> {
  const game = turnGameOf(w);
  const line = game.fixtures.firstSideVictory;
  const side = present(
    gameSides(game.shared.turnGame.rules)[seat],
    'gameSides(game.shared.turnGame.rules)[seat]'
  );
  followsKnownLine(w, line);
  await setupGameSession(w, {
    third: 'carol',
    fourth: 'dave',
    moves: line.slice(0, plyWithMover(game, line, side)),
  });
}

Given(
  'Alice, Bob, Carol and Dave are setting up a four-player game session',
  async (w) =>
    setupGameSession(w, {
      third: 'carol',
      fourth: 'dave',
      ready: false,
      active: false,
    })
);
Given('all four people are ready for the game session', async (w) => {
  for (const person of PEOPLE) await chosen(w, person, { operation: 'ready' });
});
Given(
  'Alice, Bob and Carol are ready in a four-player game session with an open fourth side',
  async (w) =>
    setupGameSession(w, { third: 'carol', fourth: 'open', active: false })
);
Given('Alice, Bob and Carol are ready but Dave is not ready', async (w) => {
  for (const person of PEOPLE.slice(0, -1))
    await chosen(w, person, { operation: 'ready' });
  await chosen(w, 'dave', { operation: 'unready' });
});
Given(
  'Alice, Bob, Carol and Dave have a four-player game session under way',
  async (w) => setupGameSession(w, { third: 'carol', fourth: 'dave' })
);
Given(
  'Alice, Bob, Carol and Dave have a four-player game session with Bob to move',
  async (w) => toMove(w, 1)
);
Given(
  'Alice, Bob, Carol and Dave have a four-player game session with Alice to move',
  async (w) => toMove(w, 0)
);
Given(
  "Alice, Bob, Carol and Dave have a four-player game session in Alice's space with Alice to move",
  async (w) => {
    await toMove(w, 0);
    expect(hostOf(w)).toBe('alice');
  }
);
Given('Alice has offered a draw accepted by Bob and Carol', async (w) => {
  await chosen(w, 'alice', { operation: 'offer' });
  await chosen(w, 'bob', { operation: 'agree' });
  await chosen(w, 'carol', { operation: 'agree' });
});
Given('Alice has offered a draw accepted by Bob', async (w) => {
  await chosen(w, 'alice', { operation: 'offer' });
  await chosen(w, 'bob', { operation: 'agree' });
});
Given(
  'Alice, Bob, Carol and Dave have a four-player game session played at 1+0 with Carol to move',
  async (w) =>
    setupGameSession(w, {
      third: 'carol',
      fourth: 'dave',
      clock: { minutes: 1, increment: 0 },
      moves: turnGameOf(w).fixtures.firstSideVictory.slice(0, 2),
    })
);

Then("the four sides follow the game's declared turn order", async (w) => {
  expect((await current(w)).sides).toEqual([
    ...gameSides(turnGameOf(w).shared.turnGame.rules),
  ]);
  for (const [index, person] of PEOPLE.entries()) {
    const seen = await w.s.read(gameSessionView, person);
    expect(seen.mySide).toBe(
      present(
        (await current(w)).sides[index],
        '(await current(w)).sides[index]'
      )
    );
  }
});
Then(
  '{actor} is told every side needs a participant',
  async (w, actor: string) => toldOf(w, actor, 'every side needs a participant')
);
Then('{actor} keeps the game session turn', async (w, actor: string) => {
  const game = await gameShownToOthers(w, actor);
  expect(game.status).toBe('active');
  expect(game[game.turn].person).toBe(await identityOf(w, actor));
});
Then('Carol cannot make a game session move before Bob', async (w) => {
  const seen = await w.s.read(gameSessionView, 'carol');
  expect(seen.gates['move']).toBe(false);
});
Then(
  "the game session is still under way awaiting Dave's agreement",
  async (w) => {
    const game = await current(w);
    expect(game.status).toBe('active');
    expect(game.drawAcceptedBy).toHaveLength(3);
    expect(game.drawAcceptedBy).not.toContain(await identityOf(w, 'dave'));
  }
);
Then(
  'the game session is finished as a draw because a participant withdrew',
  async (w) => {
    expect(await current(w)).toMatchObject({
      status: 'completed',
      outcome: 'draw',
      outcomeReason: 'participant withdrew',
    });
  }
);
Then(
  'the game session is finished as a draw because a participant ran out of time',
  async (w) => {
    expect(await current(w)).toMatchObject({
      status: 'completed',
      outcome: 'draw',
      outcomeReason: 'timeout',
    });
  }
);

async function toldWhoEnded(w: HarnessWorld, what: string): Promise<void> {
  const carol = await w.s.read(nameEveryoneSeesOf, 'carol');
  for (const person of PEOPLE) {
    const ui = await w.s.read(actorUi, person);
    await ui
      .get('game-session-result-headline')
      .expect.text(person === 'carol' ? `You ${what}` : `${carol} ${what}`);
    await ui
      .get('game-session-outcome')
      .expect.text('Nobody wins', { exact: false });
  }
}
Then('everyone is told Carol resigned and nobody won', async (w) =>
  toldWhoEnded(w, 'resigned')
);
Then('everyone is told Carol ran out of time and nobody won', async (w) =>
  toldWhoEnded(w, 'ran out of time')
);
