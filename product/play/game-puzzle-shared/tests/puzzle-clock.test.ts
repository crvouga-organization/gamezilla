import { describe, expect, test } from 'bun:test';

import {
  attemptActiveMs,
  attemptActiveMsOverSteps,
  formatPuzzleClock,
  isPuzzleClockRunning,
  puzzleElapsedMs,
  puzzleRestingElapsedMs,
  puzzleSpentMs,
  wholeSecondsMs,
} from '@product/game-puzzle-shared/puzzle-clock';

describe('puzzle clock', () => {
  test('projects a running and frozen elapsed duration', () => {
    expect(
      puzzleElapsedMs({ startedAtMs: null, endedAtMs: null, nowMs: 5 })
    ).toBeNull();
    expect(
      puzzleElapsedMs({ startedAtMs: 1_000, endedAtMs: null, nowMs: 4_250 })
    ).toBe(3_250);
    expect(
      puzzleElapsedMs({ startedAtMs: 1_000, endedAtMs: 3_000, nowMs: 9_000 })
    ).toBe(2_000);
    expect(
      puzzleElapsedMs({ startedAtMs: 4_000, endedAtMs: null, nowMs: 2_000 })
    ).toBe(0);
  });

  test('formats minutes and seconds without resetting after an hour', () => {
    expect(formatPuzzleClock(0)).toBe('0:00');
    expect(formatPuzzleClock(90_000)).toBe('1:30');
    expect(formatPuzzleClock(3_661_000)).toBe('61:01');
  });

  test('keeps only the whole seconds the label can show', () => {
    expect(wholeSecondsMs(0)).toBe(0);
    expect(wholeSecondsMs(999)).toBe(0);
    expect(wholeSecondsMs(3_250)).toBe(3_000);
    expect(wholeSecondsMs(-5)).toBe(0);
    expect(formatPuzzleClock(wholeSecondsMs(3_999))).toBe(
      formatPuzzleClock(3_999)
    );
  });

  test('runs only while solving or waiting after a wrong move', () => {
    expect(isPuzzleClockRunning('solving')).toBe(true);
    expect(isPuzzleClockRunning('wrong')).toBe(true);
    expect(isPuzzleClockRunning('skipped')).toBe(false);
    expect(isPuzzleClockRunning('solved')).toBe(false);
    expect(isPuzzleClockRunning('loading')).toBe(false);
    expect(isPuzzleClockRunning('invalid')).toBe(false);
    expect(isPuzzleClockRunning('idle')).toBe(false);
  });
});

describe('puzzle clock paused while away', () => {
  test('adds the stretch running now to the time already spent', () => {
    expect(puzzleSpentMs({ bankedMs: 0, sinceMs: 1_000 }, 4_250)).toBe(3_250);
    expect(puzzleSpentMs({ bankedMs: 7_000, sinceMs: 1_000 }, 4_250)).toBe(
      10_250
    );
    expect(puzzleSpentMs({ bankedMs: 7_000, sinceMs: 5_000 }, 4_000)).toBe(
      7_000
    );
  });

  test('a resting clock shows the time spent, never time away', () => {
    expect(
      puzzleRestingElapsedMs({
        spentMs: 4_000,
        startedAtMs: 1_000,
        endedAtMs: 600_000,
      })
    ).toBe(4_000);
    expect(
      puzzleRestingElapsedMs({
        spentMs: undefined,
        startedAtMs: 1_000,
        endedAtMs: 3_000,
      })
    ).toBe(2_000);
    expect(
      puzzleRestingElapsedMs({
        spentMs: undefined,
        startedAtMs: 1_000,
        endedAtMs: null,
      })
    ).toBe(0);
    expect(
      puzzleRestingElapsedMs({
        spentMs: 4_000,
        startedAtMs: null,
        endedAtMs: null,
      })
    ).toBeNull();
  });
});

describe('time spent on a saved attempt', () => {
  const saved = new Date(1_000_000).toISOString();
  const spent = (active_ms: number | null, nowMs: number) =>
    attemptActiveMs({ active_ms, updated_at: saved }, nowMs);

  test('grows by the time since the last move', () => {
    expect(spent(0, 1_004_000)).toBe(4000);
    expect(spent(7000, 1_004_000)).toBe(11_000);
  });

  test('counts a long pause as five minutes at most', () => {
    expect(spent(7000, 1_300_000)).toBe(307_000);
    expect(spent(7000, 9_000_000)).toBe(307_000);
  });

  test('never shrinks when the device clock goes back', () => {
    expect(spent(7000, 900_000)).toBe(7000);
  });

  test('stays unknown for an attempt saved before time was kept', () => {
    expect(spent(null, 1_004_000)).toBeNull();
    expect(attemptActiveMs({ updated_at: saved }, 1_004_000)).toBeNull();
  });

  test('keeps what it has when the last save has no readable time', () => {
    expect(
      attemptActiveMs({ active_ms: 7000, updated_at: 'soon' }, 1_004_000)
    ).toBe(7000);
  });

  test('several steps saved at once count each pause between them', () => {
    const over = (active_ms: number | null, pauses: readonly number[]) =>
      attemptActiveMsOverSteps(
        { active_ms, updated_at: saved },
        1_010_000,
        pauses
      );
    expect(over(7000, [])).toBe(17_000);
    expect(over(7000, [4000, 2000])).toBe(17_000);
    expect(over(7000, [-4000])).toBe(21_000);
    expect(over(null, [4000])).toBeNull();
  });
});
