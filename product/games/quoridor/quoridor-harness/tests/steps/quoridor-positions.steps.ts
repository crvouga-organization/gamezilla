import { expect } from 'bun:test';
import { Given, Then, When } from '@product/test-world-harness/define';
import { moveQuoridorPawn } from '@product/quoridor-harness/quoridor-actions';
import { quoridorBefore, setupQuoridor, viewQuoridor } from './quoridor-world';

Given('Alice has a new Classic Quoridor game', (w) => setupQuoridor(w));
Given('Alice and Bob have a new Classic Quoridor game', (w) =>
  setupQuoridor(w)
);
Given('Alice has the Quoridor position with South on e3 and North on e8', (w) =>
  setupQuoridor(w, { fixture: 'backward' })
);
Given(
  'Alice has the Quoridor position with South on e2, North on e8 and a horizontal wall at d2',
  (w) => setupQuoridor(w, { fixture: 'step-wall' })
);
Given('Alice has the Quoridor position with South on e4 and North on e5', (w) =>
  setupQuoridor(w, { fixture: 'face' })
);
Given(
  'Alice has the Quoridor position with South on e4, North on e5 and a horizontal wall at d4',
  (w) => setupQuoridor(w, { fixture: 'jump-wall' })
);
Given(
  'Alice has the Quoridor position with South on e4, North on e5 and a horizontal wall at d5',
  (w) => setupQuoridor(w, { fixture: 'diagonal-wall' })
);
Given('Alice has the Quoridor position with South on h5 and North on i5', (w) =>
  setupQuoridor(w, { fixture: 'diagonal-edge' })
);
Given(
  'Alice has the Quoridor position with South on e4, North on e5, a horizontal wall at d5 and a vertical wall at d4',
  (w) => setupQuoridor(w, { fixture: 'diagonal-sidewall' })
);
Given(
  'Alice has the hill mode Quoridor position with South on d3, West on d4, North on d5 and East on i5',
  (w) => setupQuoridor(w, { mode: 'hill', fixture: 'triple' })
);
Given('Alice has the Quoridor position with South on d8 and North on e7', (w) =>
  setupQuoridor(w, { fixture: 'classic-goal' })
);
Given('Alice has the Quoridor position with South on e4 and North on e8', (w) =>
  setupQuoridor(w, { fixture: 'classic-center' })
);
Given(
  'Alice has the hill mode Quoridor position with South on e4, West on a5, North on e9 and East on i5',
  (w) => setupQuoridor(w, { mode: 'hill', fixture: 'hill-goal' })
);
Given(
  'Alice has the hill mode Quoridor position with South on d8, West on a5, North on e9 and East on i5',
  (w) => setupQuoridor(w, { mode: 'hill', fixture: 'hill-wronggoal' })
);
Given(
  'Alice has the hill mode Quoridor position with South on e3, West on a5, North on e9 and East on i5',
  (w) => setupQuoridor(w, { mode: 'hill', fixture: 'hill-continue' })
);
Given(
  'Alice, Bob, Carol and Dave have a King of the Hill game after each of the first three players has moved',
  (w) => setupQuoridor(w, { mode: 'hill', moves: ['e2', 'a4', 'e8'] })
);

When(
  '{actor} moves her/his Quoridor pawn to {word}',
  (w, actor: string, square: string) =>
    w.s.apply(moveQuoridorPawn, actor, square)
);
When(
  '{actor} moves her/his Quoridor pawn to {word} using the keyboard',
  (w, actor: string, square: string) =>
    w.s.apply(moveQuoridorPawn, actor, square, true)
);

Then("South's Quoridor pawn is on {word}", async (w, square: string) => {
  expect((await viewQuoridor(w)).pawnLabels[0]).toContain(square);
});
Then("East's Quoridor pawn is on {word}", async (w, square: string) => {
  expect((await viewQuoridor(w)).pawnLabels[3]).toContain(square);
});
Then('North has the Quoridor turn', async (w) =>
  expect((await viewQuoridor(w)).current?.turn).toBe('black')
);
Then('West has the Quoridor turn', async (w) =>
  expect((await viewQuoridor(w)).current?.turn).toBe('black')
);
Then('South has the Quoridor turn', async (w) =>
  expect((await viewQuoridor(w)).current?.turn).toBe('white')
);
Then(
  '{actor} is told the Quoridor pawn move is not allowed',
  async (w, actor: string) =>
    expect((await viewQuoridor(w, actor)).error).toBe('move is illegal')
);
Then("{actor} is told it is South's Quoridor turn", async (w, actor: string) =>
  expect((await viewQuoridor(w, actor)).error).toBe('Quoridor turn: South')
);
Then(
  'the Quoridor board, remaining walls and turn are unchanged',
  async (w) => {
    const before = quoridorBefore(w);
    const now = await viewQuoridor(w);
    expect(now.current).toEqual(before.current);
    expect(now.game).toEqual(before.game);
  }
);
