import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { present } from '@platform/assert-shared/present';
import type {
  CompanionSuggestion,
  MoveVerdict,
} from '@platform/turn-game-shared/game-companion';
import {
  decodeQuoridor,
  playQuoridor,
} from '@product/quoridor-shared/quoridor';
import entry from '@product/quoridor-shared/quoridor-analysis.actor';
import {
  quoridorBots,
  quoridorHillRules,
  quoridorRules,
} from '@product/quoridor-shared/quoridor-rules';
import {
  quoridorGameClient,
  quoridorHillGameClient,
} from '../src/quoridor-game-client';
import { quoridorCompanion } from '../src/quoridor-review';

test('review identifies the missed defensive wall and credits the winning step', async () => {
  const guide = await quoridorGameClient.presentation.companion?.();
  expect(guide).toBe(quoridorCompanion);
  const position =
    'quoridor:1:classic:e2,d9,e3,d8,e4,d7,e5,d6,e6,d5,e7,d4,e8,d3,e9';
  const moves = quoridorRules.moves(position, '', []);
  const review = quoridorCompanion.review({ moves, from: 13, viewer: 'black' });
  const missed = review.next();
  expect(missed).toMatchObject({
    grade: 'blunder',
    side: 'black',
    ply: 14,
    firstSeatShare: 1,
  });
  expect(missed?.message).toContain('e9');
  expect(missed?.score).toBe('South +1 step');
  const wall = present(missed?.better, 'better wall');
  expect(wall.reason).toContain('e9');
  const before = present(moves[13], 'move').before;
  expect(playQuoridor(decodeQuoridor(before), wall.action)).not.toBeNull();
  const hint = present(
    quoridorCompanion.suggest(before),
    'defensive wall hint'
  );
  expect(hint.action).toBe(wall.action);
  expect(hint.steps[1]?.message).toBe(
    'Center a wall where d8, e8, d9 and e9 meet. Horizontal or vertical?'
  );
  expect(hint.steps[2]?.message).toContain('Horizontal wall at d8.');
  expect(review.next()).toMatchObject({
    grade: 'great',
    side: 'white',
    ply: 15,
    accuracy: 100,
    better: null,
  });
  expect(review.next()).toBeNull();
  expect(quoridorCompanion.suggest(position)).toBeNull();
});

test('all four hill seats receive individual review and staged hints', async () => {
  expect(await quoridorHillGameClient.presentation.companion?.()).toBe(
    quoridorCompanion
  );
  const before = 'quoridor:1:hill:e2,b5,e8,h5,e3,c5,e7,g5,e4,d5,e6,f5,e3,c5,e7';
  const moves = quoridorHillRules.moves(before + ',e5', '', []);
  const review = quoridorCompanion.review({
    moves,
    from: 12,
    viewer: null,
    quick: true,
  });
  for (const side of ['white', 'black', 'red']) {
    expect(review.next()).toMatchObject({
      side,
      grade: 'miss',
      better: { action: 'e5' },
    });
  }
  expect(review.next()).toMatchObject({
    side: 'blue',
    grade: 'great',
    firstSeatShare: 0,
  });
  const hint = quoridorCompanion.suggest(before);
  expect(hint?.steps[0]?.message).toStartWith('You can win this turn.');
  expect(hint?.steps[0]?.message).not.toContain('e5');
  expect(hint?.steps[1]?.message).toStartWith('Move your pawn from');
  expect(hint?.steps.at(-1)?.message).toContain('e5');
  expect(hint?.steps.at(-1)?.cells).toEqual(['e5']);
});

test('actor review and hint match local results from a resumed position', async () => {
  const moves = quoridorRules.moves(
    'quoridor:1:classic:e2,d9,e3,d8,e4,d7,e5,d6,e6,d5,e7,d4,e8,d3,e9',
    '',
    []
  );
  const tasks = quoridorCompanion.tasks;
  const position = moves.at(-2)?.before;
  if (!tasks || !position) throw new Error('Missing analysis fixture');
  const release = installActorHost((name) => {
    if (name !== 'quoridor-analysis') return null;
    const [client, worker] = localPorts();
    entry(worker);
    return client;
  });
  try {
    for (const quick of [false, true]) {
      const input = { moves, from: moves.length - 2, viewer: null, quick };
      const expected = quoridorCompanion.review(input);
      const actual: MoveVerdict[] = [];
      const complete = await new Promise<boolean>((resolve) => {
        expect(
          tasks.review(input, (v) => actual.push(v), resolve)
        ).toBeFunction();
      });
      expect(complete).toBe(true);
      expect([expected.next(), expected.next()]).toEqual(actual);
    }
    const hint = await new Promise<CompanionSuggestion | null>((resolve) => {
      expect(tasks.suggest(position, resolve)).toBeFunction();
    });
    expect(hint).toEqual(quoridorCompanion.suggest(position));

    for (const strength of ['medium', 'hard'] as const) {
      let draws = 0;
      const random = () => {
        draws++;
        return 0.77;
      };
      const expected = quoridorBots.choose(position, strength, random, null);
      const count = draws;
      draws = 0;
      const action = await new Promise<string | null>((resolve) => {
        expect(tasks.reply(position, strength, random, resolve)).toBeFunction();
      });
      expect(action).toBe(expected);
      expect(draws).toBe(count);
    }
  } finally {
    release();
  }
});
