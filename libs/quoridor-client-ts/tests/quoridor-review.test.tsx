import { expect, test } from 'bun:test';
import {
  decodeQuoridor,
  playQuoridor,
} from '@libs/quoridor-shared-ts/quoridor';
import {
  quoridorHillRules,
  quoridorRules,
} from '@libs/quoridor-shared-ts/quoridor-rules';
import { present } from '@pkgs/assert-root-shared-ts/present';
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
  expect(quoridorCompanion.suggest(before)?.action).toBe(wall.action);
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
