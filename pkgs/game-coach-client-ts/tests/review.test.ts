import { describe, expect, test } from 'bun:test';
import {
  PUZZLE_SWIPE_THRESHOLD_PX,
  puzzleNavIntentFromKey,
  puzzleNavIntentFromSwipe,
  puzzleSwipeHandlers,
} from '../src/review-policy';

describe('§7 nav keymap', () => {
  test('arrows step, Home / End jump', () => {
    expect(puzzleNavIntentFromKey('ArrowLeft')).toBe('back');
    expect(puzzleNavIntentFromKey('ArrowRight')).toBe('forward');
    expect(puzzleNavIntentFromKey('ArrowUp')).toBe('back');
    expect(puzzleNavIntentFromKey('ArrowDown')).toBe('forward');
    expect(puzzleNavIntentFromKey('Home')).toBe('start');
    expect(puzzleNavIntentFromKey('End')).toBe('end');
  });

  test('every other key is left alone', () => {
    for (const key of ['a', 'Enter', 'Escape', 'Tab', ' ', 'PageUp']) {
      expect(puzzleNavIntentFromKey(key)).toBeNull();
    }
  });
});

describe('§7 swipe map', () => {
  test('a left drag goes forward, a right drag goes back', () => {
    expect(puzzleNavIntentFromSwipe({ dx: -80, dy: 2 })).toBe('forward');
    expect(puzzleNavIntentFromSwipe({ dx: 80, dy: 2 })).toBe('back');
  });

  test('short travel is a tap, not a swipe', () => {
    expect(
      puzzleNavIntentFromSwipe({ dx: PUZZLE_SWIPE_THRESHOLD_PX - 1, dy: 0 })
    ).toBeNull();
    expect(puzzleNavIntentFromSwipe({ dx: 0, dy: 0 })).toBeNull();
  });

  test('a mostly-vertical drag is a scroll, not a swipe', () => {
    expect(puzzleNavIntentFromSwipe({ dx: 40, dy: 90 })).toBeNull();
    expect(puzzleNavIntentFromSwipe({ dx: -40, dy: -90 })).toBeNull();
  });

  test('non-finite travel never scrubs', () => {
    expect(puzzleNavIntentFromSwipe({ dx: Number.NaN, dy: 0 })).toBeNull();
    expect(
      puzzleNavIntentFromSwipe({ dx: 100, dy: Number.POSITIVE_INFINITY })
    ).toBeNull();
  });
});

test('release after cancellation cannot seek, and a drag has at most one result', () => {
  const intents: string[] = [];
  const handlers = puzzleSwipeHandlers((intent) => intents.push(intent));
  const origin = new PointerEvent('pointerdown', {
    clientX: 120,
    clientY: 48,
    pointerId: 1,
  });
  const end = new PointerEvent('pointerup', {
    clientX: 22,
    clientY: 47,
    pointerId: 1,
  });
  handlers.onPointerDown(origin);
  handlers.onPointerCancel();
  handlers.onPointerUp(end);
  expect(intents).toEqual([]);
  handlers.onPointerDown(origin);
  handlers.onPointerUp(end);
  handlers.onPointerUp(end);
  expect(intents).toEqual(['forward']);
});

import { puzzlePlan } from '../src/coaching-policy';

for (const browsing of [true, false]) {
  for (const task of ['attempt', 'correction', 'result'] as const) {
    test(`${String(browsing)} ${task} schedules corrections without displacing the result`, () => {
      expect(puzzlePlan({ supportsMoveBrowsing: browsing, task })).toEqual({
        measure: browsing ? 'width' : 'fit',
        persistent: task !== 'result',
        reveal: task === 'correction',
      });
    });
  }
}
