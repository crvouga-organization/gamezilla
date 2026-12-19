import { expect, test } from 'bun:test';
import { reviewPublicActions } from '@libs/game-session-client-ts/review-public-actions';

const actions = ['pass:white', '2C', 'QC', 'AS', 'JS'];
const moves = actions.map((uci) => ({ uci, san: 'label' }));

test('session and history expose only resolved actions through the displayed ply', () => {
  let ply = 0;
  for (const log of [{ moves }, { moves, actions }]) {
    const read = reviewPublicActions(
      () => true,
      () => log,
      () => ply
    );
    for (ply of [0, 1, 5, 2, 0]) {
      expect(read?.()).toEqual(actions.slice(0, ply));
    }
    for (ply of [-1, 0.5, NaN, Infinity, 6]) expect(read?.()).toEqual([]);
  }
});

test('disabled boards and stale accessors cannot read the new game', () => {
  let enabled = true;
  const log = () => {
    if (!enabled) throw new Error('private record accessed');
    return { moves };
  };
  const retained = reviewPublicActions(
    () => enabled,
    log,
    () => 1
  );
  expect(retained?.()).toEqual(['pass:white']);
  enabled = false;
  expect(
    reviewPublicActions(
      () => enabled,
      log,
      () => 1
    )
  ).toBeUndefined();
  expect(retained?.()).toEqual([]);
});

test('missing or inconsistent history never substitutes labels or a partial log', () => {
  for (const saved of [undefined, actions.slice(1), [...actions, 'next']]) {
    const read = reviewPublicActions(
      () => true,
      () => ({ moves, actions: saved }),
      () => 2
    );
    expect(read?.()).toEqual([]);
  }
});
