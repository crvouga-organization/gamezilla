import { describe, expect, test } from 'bun:test';
import { createPremoveQueue } from '@product/chess-board-core-shared/premove-queue';

describe('premove queue updates', () => {
  test('a rejected capacity change leaves the previous limit in force', () => {
    const q = createPremoveQueue(1);
    expect(() => q.setMax(Number.NaN)).toThrow('premove');
    expect(() => q.setMax(-1)).toThrow('premove');
    expect(() => q.setMax(1.5)).toThrow('premove');
    expect(() => createPremoveQueue(Infinity)).toThrow('premove');
    expect(q.enqueue({ from: 'e2', to: 'e4' })).toBe(true);
    expect(q.enqueue({ from: 'd2', to: 'd4' })).toBe(false);
  });

  test('shifting publishes the remaining moves in one notification', () => {
    const q = createPremoveQueue(3);
    const moves = [
      { from: 'e2', to: 'e4' },
      { from: 'd2', to: 'd4' },
      { from: 'e7', to: 'e8', promotion: 'n' },
    ] as const;
    for (const move of moves) q.enqueue(move);
    const initial = q.list();
    const sizes: number[] = [];
    q.subscribe(() => sizes.push(q.list().length));
    expect(q.shift()).toEqual(moves[0]);
    expect(q.list()).toEqual(moves.slice(1));
    expect(initial).toEqual(moves);
    expect(sizes).toEqual([2]);
    expect(q.shift()).toEqual(moves[1]);
    expect(q.shift()).toEqual(moves[2]);
    expect(q.shift()).toBeNull();
    expect(sizes).toEqual([2, 1, 0]);
  });
});

describe('createPremoveQueue', () => {
  test('enqueues up to max and rejects when full', () => {
    const q = createPremoveQueue(2);
    expect(q.enqueue({ from: 'e2', to: 'e4' })).toBe(true);
    expect(q.enqueue({ from: 'd2', to: 'd4' })).toBe(true);
    expect(q.enqueue({ from: 'c2', to: 'c4' })).toBe(false);
    expect(q.list()).toEqual([
      { from: 'e2', to: 'e4' },
      { from: 'd2', to: 'd4' },
    ]);
  });

  test('cancelLast and clear notify subscribers', () => {
    const q = createPremoveQueue(3);
    let n = 0;
    const unsub = q.subscribe(() => {
      n += 1;
    });
    q.enqueue({ from: 'a2', to: 'a3' });
    q.enqueue({ from: 'b2', to: 'b3' });
    expect(n).toBe(2);
    q.cancelLast();
    expect(q.list()).toEqual([{ from: 'a2', to: 'a3' }]);
    expect(n).toBe(3);
    q.clear();
    expect(q.list()).toEqual([]);
    expect(n).toBe(4);
    unsub();
    q.enqueue({ from: 'c2', to: 'c3' });
    expect(n).toBe(4);
  });

  test('setMax trims the queue', () => {
    const q = createPremoveQueue(4);
    q.enqueue({ from: 'a2', to: 'a4' });
    q.enqueue({ from: 'b2', to: 'b4' });
    q.enqueue({ from: 'c2', to: 'c4' });
    q.setMax(1);
    expect(q.list()).toEqual([{ from: 'a2', to: 'a4' }]);
    expect(q.enqueue({ from: 'd2', to: 'd4' })).toBe(false);
  });

  test('stores promotion on queued premoves', () => {
    const q = createPremoveQueue();
    expect(q.enqueue({ from: 'e7', to: 'e8', promotion: 'n' })).toBe(true);
    expect(q.list()[0]?.promotion).toBe('n');
  });
});
