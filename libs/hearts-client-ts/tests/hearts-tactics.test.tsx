import { expect, test } from 'bun:test';
import { heartsLesson } from '@libs/hearts-client-ts/hearts-lesson';
import { decodeHearts } from '@libs/hearts-shared-ts/hearts-position';
import { takenPoints } from '@libs/hearts-shared-ts/hearts-tricks';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { prefetchDeferred } from '@pkgs/async-root-shared-ts/deferred';
import { fireEvent } from '@solidjs/testing-library';
import { byTestId, renderBoard } from './render';

await prefetchDeferred();

function lesson(id: string) {
  return present(
    heartsLesson.find((step) => step.id === id),
    id
  );
}

function points(position: string) {
  return takenPoints(present(decodeHearts(position), 'the played deal'));
}

test('Classic accepts every duck from the practice hand and rejects unavailable cards', () => {
  const step = lesson('avoid-taking-hearts');
  const position = step.initial();
  const moves: string[] = [];
  const view = renderBoard(() => (
    <step.Board
      position={position}
      moveCount={0}
      syncKey={0}
      complete={false}
      readOnly={false}
      showGuide={false}
      onAction={(card) => moves.push(card)}
      onLeave={() => undefined}
      onGuide={() => undefined}
    />
  ));
  expect(view.getByRole('toolbar').querySelectorAll('button')).toHaveLength(12);
  for (const card of ['AD', '4D', '8D']) {
    fireEvent.click(byTestId(`practice-board-card-${card}`));
  }
  expect(moves).toEqual(['AD', '4D', '8D']);
  expect(step.play(position, 'AD', 0)).toBeNull();
  expect(step.mistakePrompt?.('AD', position, 0)).toContain('1 point');
  expect(step.mistakePrompt?.('AD', position, 0)).toContain('4♦');
  expect(step.play(position, '2D', 0)).toBeNull();
  expect(step.play(position, '7H', 0)).toBeNull();
  for (const card of ['4D', '8D']) {
    const result = present(step.play(position, card, 0), 'a safe follow');
    expect(step.reachedGoal?.(result, 1)).toBe(true);
    expect(points(result)).toEqual([1, 0, 0, 0]);
  }
});

test('Classic distinguishes a cheap discard from winning the queen and three hearts', () => {
  const discard = lesson('dump-the-queen');
  const start = discard.initial();
  expect(discard.play(start, 'AH', 0)).toBeNull();
  expect(discard.mistakePrompt?.('AH', start, 0)).toContain('13 points');
  expect(discard.mistakePrompt?.('AH', start, 0)).toContain('Q♠');
  expect(points(present(discard.play(start, 'QS', 0), 'discard'))).toEqual([
    0, 0, 0, 14,
  ]);

  const duck = lesson('duck-a-heart-lead');
  const last = duck.initial();
  expect(duck.play(last, 'JH', 0)).toBeNull();
  expect(duck.mistakePrompt?.('JH', last, 0)).toContain('16 points');
  expect(duck.mistakePrompt?.('JH', last, 0)).toContain('5♥');
  expect(points(present(duck.play(last, '5H', 0), 'duck'))).toEqual([
    17, 0, 0, 0,
  ]);
});

test('Spot compares legal discards, restores the next lead and labels unsettled points', () => {
  const step = lesson('spot-hearts');
  const start = step.initial();
  expect(step.mistakePrompt?.('JH', start, 0)).toContain('11 points');
  expect(step.mistakePrompt?.('JH', start, 0)).toContain('14 points');
  const position = present(step.play(start, 'AH', 0), 'next lead');
  expect(step.reachedGoal?.(position, 1)).toBe(false);
  expect(points(position)).toEqual([0, 0, 0, 39]);
  expect(step.nextPrompt?.(position, 1)).toContain('39 points');
  expect(step.mistakePrompt?.('JH', position, 1)).toContain(
    '20 points on the table so far'
  );
  expect(step.mistakePrompt?.('3H', position, 1)).toContain('8♥');
  expect(step.play(position, '3H', 1)).toBeNull();
  expect(step.play(position, 'AH', 1)).toBeNull();
  const solved = present(step.play(position, '8H', 1), 'safe second play');
  expect(step.reachedGoal?.(solved, 2)).toBe(true);
  expect(points(solved)).toEqual([0, 0, 0, 39]);
  expect(step.play(step.initial(), 'AH', 0)).toBe(position);
});

for (const [id, best, cost, alternative] of [
  ['stop-the-moon', 'JH', 4, 26],
  ['price-the-last-trick', 'KH', 33, 46],
] as const) {
  test(`${id} mounts only the two remaining cards and explains the losing line`, () => {
    const step = lesson(id);
    const start = step.initial();
    const attempts: string[] = [];
    const view = renderBoard(() => (
      <step.Board
        position={start}
        moveCount={0}
        syncKey={0}
        complete={false}
        readOnly={false}
        showGuide={false}
        onAction={(card) => attempts.push(card)}
        onLeave={() => undefined}
        onGuide={() => undefined}
      />
    ));
    expect(view.getByRole('toolbar').querySelectorAll('button')).toHaveLength(
      2
    );
    for (const card of ['8H', best])
      fireEvent.click(byTestId('practice-board-card-' + card));
    expect(attempts).toEqual(['8H', best]);
    expect(step.play(start, '8H', 0)).toBeNull();
    expect(step.mistakePrompt?.('8H', start, 0)).toContain(String(alternative));
    expect(step.play(start, 'AH', 0)).toBeNull();
    const result = present(step.play(start, best, 0), 'the cheaper choice');
    expect(points(result)[0]).toBe(cost);
    expect(step.success()).toContain(String(cost));
    expect(step.play(result, best, 1)).toBeNull();
  });
}
