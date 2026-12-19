import { expect, test } from 'bun:test';
import { connectFourRules } from '@libs/connect-four-shared-ts/connect-four-rules';
import { connectFourPresentation } from '../src/connect-four-presentation';
import { connectFourCompanion } from '../src/connect-four-review';

function history(drops: string) {
  return connectFourRules.moves('c4:1:' + drops, '', [...drops]);
}

test('the game review grades a missed block, points at a playable alternative and credits the finish', async () => {
  const guide = await connectFourPresentation.companion?.();
  expect(guide).toBe(connectFourCompanion);
  const reviewer = connectFourCompanion.review({
    moves: history('0010203'),
    viewer: 'black',
    from: 5,
  });
  expect(reviewer.think()).toBe(true);
  const missed = reviewer.next();
  expect(missed).toMatchObject({
    ply: 6,
    side: 'black',
    grade: 'blunder',
    firstSeatShare: 1,
    better: { action: '3', label: 'column 4' },
  });
  expect(missed?.better?.reason).toContain('closes the gap');
  expect(missed?.accuracy).toBeLessThan(100);
  expect(reviewer.next()).toMatchObject({
    ply: 7,
    side: 'white',
    grade: 'great',
    firstSeatShare: 1,
    accuracy: 100,
    better: null,
  });
  expect(reviewer.next()).toBeNull();
});

test('a fork is explained with both winning columns, including in quick review', () => {
  for (const quick of [true, false]) {
    const reviewer = connectFourCompanion.review({
      moves: history('11212'),
      viewer: 'white',
      from: 4,
      quick,
    });
    const verdict = reviewer.next();
    expect(verdict?.grade).toBe('miss');
    expect(verdict?.better?.action).toBe('3');
    expect(verdict?.better?.reason).toContain('Columns 1 and 5');
  }
});

test('hints reveal the best drop in stages, suppressing moves on completed boards', () => {
  const hint = connectFourCompanion.suggest('c4:1:00102');
  expect(hint?.action).toBe('3');
  expect(hint?.steps[0]).not.toContain('Column 4');
  expect(hint?.steps.at(-1)).toContain('Column 4');
  expect(connectFourCompanion.suggest('c4:1:0010203')).toBeNull();
});

test('a disc that gives the other player a winning platform is flagged', () => {
  const reviewer = connectFourCompanion.review({
    moves: history('01001223'),
    viewer: null,
    from: 7,
  });
  expect(reviewer.next()?.message).toContain('above it in column 4');
});

test('review and staged hints preserve the winning pop and five-disc rules', () => {
  for (const [position, action] of [
    ['c4:2:p71:2,0,0,1,1,4,3,3,3,5,2,6', 'p71:p3'],
    ['c4:2:c91:2,0,3,0,4,0,5,0', 'c91:6'],
  ] as const) {
    const end = connectFourRules.play(position, action, '', []);
    if (!end) throw new Error('missing finish');
    const moves = connectFourRules.moves(end.position, '', []);
    const guide = connectFourCompanion.review({
      moves,
      viewer: null,
      from: moves.length - 1,
    });
    expect(guide.next()?.firstSeatShare).toBe(1);
    expect(guide.next()).toBeNull();
    const suggestion = connectFourCompanion.suggest(position);
    expect(suggestion?.action.startsWith(action.slice(0, 4))).toBe(true);
    expect(
      connectFourRules.play(position, suggestion?.action ?? '', '', [])?.winner
    ).toBe('white');
  }
});
