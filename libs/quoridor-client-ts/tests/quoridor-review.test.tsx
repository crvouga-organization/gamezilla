import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  decodeQuoridor,
  playQuoridor,
} from '@libs/quoridor-shared-ts/quoridor';
import {
  quoridorHillRules,
  quoridorRules,
} from '@libs/quoridor-shared-ts/quoridor-rules';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { MoveVerdict } from '@pkgs/turn-game-shared-ts/game-companion';
import { quoridorCompanion } from '../src/quoridor-companion';
import {
  quoridorGameClient,
  quoridorHillGameClient,
} from '../src/quoridor-game-client';

const VALID_QUORIDOR_TOPICS = new Set([
  'pathRace',
  'pathAhead',
  'pathBehind',
  'pathWin',
  'pathBlock',
  'pathJump',
  'pathWalls',
]);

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
  expect(hint?.steps[0]).not.toContain('e5');
  expect(hint?.steps.at(-1)).toContain('e5');
});

test('quoridor-companion lazy-imports heavy bot analysis and yields in budget slices', async () => {
  const source = readFileSync(
    join(import.meta.dir, '../src/quoridor-companion.tsx'),
    'utf8'
  );
  expect(source).not.toMatch(
    /import\s*\{[^}]*\}\s*from\s*['"]@libs\/quoridor-shared-ts\/quoridor-bot['"]/
  );
  expect(source).toMatch(
    /import\(\s*['"]@libs\/quoridor-shared-ts\/quoridor-bot['"]\s*\)/
  );
  await quoridorGameClient.presentation.companion?.();
  const moves = quoridorRules.moves('quoridor:1:classic:e2,e8,e3', '', []);
  const quickReviewer = quoridorCompanion.review({
    moves,
    from: 0,
    viewer: 'white',
    quick: true,
  });
  expect(quickReviewer.total).toBe(3);
  let yielded = 0;
  const verdicts: MoveVerdict[] = [];
  for (let guard = 0; guard < 200 && verdicts.length < 3; guard++) {
    if (!quickReviewer.think()) {
      yielded += 1;
      continue;
    }
    const next = quickReviewer.next();
    if (next !== null) verdicts.push(next);
  }
  expect(yielded).toBeGreaterThan(0);
  expect(verdicts).toHaveLength(3);
  expect(quickReviewer.next()).toBeNull();
});

test('4P Hill review attributes +2/+3 threats to the right seat and emits valid tableScript topics', async () => {
  await quoridorHillGameClient.presentation.companion?.();
  const moves = quoridorHillRules.moves(
    'quoridor:1:hill:e2,a4,e8,h5,e3,a3,e7,g5,e2,a2,e8,f5,e3',
    '',
    []
  );
  const review = quoridorCompanion.review({
    moves,
    from: 12,
    viewer: 'white',
  });
  const blunder = present(review.next(), 'blunder verdict');
  expect(blunder.grade).toBe('blunder');
  expect(blunder.firstSeatShare).toBe(0);
  expect(blunder.better?.action).toBe('e4v');
  expect(blunder.message).toContain('e5');
  for (const remark of [
    ...blunder.remarks,
    quoridorCompanion.greet({}),
    quoridorCompanion.outlook('quoridor:1:hill:e2,a4,e8,h5', 'red'),
    ...quoridorCompanion.watch(
      'quoridor:1:hill:e2,a4,e8,h5,e3,a3,e7,g5,e2,a2,e8,f5'
    ),
  ]) {
    expect(VALID_QUORIDOR_TOPICS.has(remark.topic)).toBe(true);
  }
});
