import { expect, test } from 'bun:test';
import { decodeConnectFour } from '@libs/connect-four-shared-ts/connect-four';
import { connectFourRules as rules } from '@libs/connect-four-shared-ts/connect-four-rules';
import { tacticalChallenges } from '../src/connect-four-challenges';
import { seriesDefense } from '../src/connect-four-defenses';
import { connectFourLesson } from '../src/connect-four-lesson';

test('either forcing continuation wins and invalid moves are rejected', () => {
  const step = tacticalChallenges.find((s) => s.id === 'force-reply');
  if (!step) throw new Error('missing challenge');
  const start = step.initial();
  const first = step.play(start, '2', 0);
  if (!first) throw new Error('missing reply');
  expect(step.play(start, '2', 0)).toBe(first);
  for (const action of ['0', '7', '-1'])
    expect(step.play(start, action, 0)).toBeNull();
  expect(step.play(first, '2', 1)).toBeNull();
  for (const [second, last] of [
    ['1', '3'],
    ['3', '1'],
  ] as const) {
    const branch = step.play(first, second, 1);
    if (!branch) throw new Error('missing branch');
    expect(step.reachedGoal?.(branch, 2)).toBe(false);
    const win = step.play(branch, last, 2);
    if (!win) throw new Error('missing win');
    expect(step.reachedGoal?.(win, 3)).toBe(true);
    expect(step.play(win, '0', 3)).toBeNull();
  }
});

for (const [id, answers, winningReply] of [
  ['connect-five-gap', ['c91:3'], 'c91:3'],
  ['pop-out-defense', ['p71:p0', 'p71:p1'], 'p71:p3'],
] as const)
  test(
    id + ' accepts precisely the moves that survive every legal reply',
    () => {
      const step = connectFourLesson.find((candidate) => candidate.id === id);
      if (!step) throw new Error('Missing challenge ' + id);
      const start = step.initial();
      const defenses: string[] = [];
      for (const action of rules.legal(start)) {
        const after = rules.play(start, action, '', []);
        if (!after) throw new Error('Invalid move ' + action);
        expect(after.winner).toBeNull();
        const wins = rules
          .legal(after.position)
          .filter(
            (reply) =>
              rules.play(after.position, reply, after.history, [action])
                ?.winner === 'black'
          );
        const safe = wins.length === 0;
        if (safe) defenses.push(action);
        else expect(wins).toEqual([winningReply]);
        expect(step.play(start, action, 0)).toBe(safe ? after.position : null);
        expect(step.reachedGoal?.(after.position, 1)).toBe(safe);
        expect(step.play(after.position, action, 0)).toBeNull();
        expect(step.play(start, action, 1)).toBeNull();
      }
      expect(defenses).toEqual([...answers]);
      for (const invalid of ['3', 'p0', 'p71:p3', 'c91:p3', 'p81:p0'])
        expect(step.play(start, invalid, 0)).toBeNull();
    }
  );

test('the extra 8×7 series is tied after two rounds and only the middle pop saves the match', () => {
  expect(connectFourLesson.map((step) => step.id)).not.toContain(
    seriesDefense.id
  );
  const start = seriesDefense.initial();
  const game = decodeConnectFour(start);
  expect(game.round).toBe(3);
  expect(game.scores).toEqual([1, 1]);
  expect(game.config).toEqual({ board: '8x7', mode: 'pop-out', targetWins: 2 });
  expect(game.turn).toBe(1);
  const legal = rules.legal(start);
  expect(legal).toHaveLength(12);
  for (const action of legal) {
    const next = rules.play(start, action, '', []);
    if (!next) throw new Error('Invalid move ' + action);
    expect(next.winner).toBeNull();
    const wins = rules
      .legal(next.position)
      .filter(
        (reply) =>
          rules.play(next.position, reply, next.history, [action])?.winner ===
          'black'
      );
    const saved = action === 'p82:p5';
    if (saved) expect(wins).toEqual([]);
    else if (action.endsWith('3')) expect(wins).toEqual(['p82:7']);
    else if (action.endsWith('7')) expect(wins).toEqual(['p82:3']);
    else expect(wins).toEqual(['p82:3', 'p82:7']);
    expect(seriesDefense.play(start, action, 0)).toBe(
      saved ? next.position : null
    );
    expect(seriesDefense.reachedGoal?.(next.position, 1)).toBe(saved);
  }
  expect(seriesDefense.play(start, 'p71:p5', 0)).toBeNull();
  expect(seriesDefense.play(start, 'p82:p5', 1)).toBeNull();
});

test('the parity exercise rejects the support blunder and forces the last column open', () => {
  const step = tacticalChallenges.find((s) => s.id === 'odd-row');
  if (!step) throw new Error('missing exercise');
  const start = step.initial();
  expect(step.play(start, '2', 0)).toBeNull();
  const first = step.play(start, '3', 0);
  const second = first && step.play(first, '3', 1);
  const end = second && step.play(second, '2', 2);
  if (!end) throw new Error('missing finish');
  expect(step.reachedGoal?.(end, 3)).toBe(true);
});
