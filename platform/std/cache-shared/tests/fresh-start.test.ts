import { describe, expect, test } from 'bun:test';
import { createBoundedCache } from '@platform/cache-shared/bounded-cache';
import {
  installAfresh,
  perInstall,
  perStart,
  startAfresh,
} from '@platform/cache-shared/fresh-start';

function counter(): () => number {
  let made = 0;
  return () => {
    made += 1;
    return made;
  };
}

describe('a fresh start', () => {
  test('begins without what was kept, and gives it back afterwards', () => {
    const kept = perStart(counter());
    expect([kept(), kept()]).toEqual([1, 1]);
    const goBack = startAfresh();
    expect([kept(), kept()]).toEqual([2, 2]);
    goBack();
    expect(kept()).toBe(1);
  });

  test('knows nothing of an earlier one', () => {
    const answers = createBoundedCache<string, string>(4);
    answers.set('kept', 'as usual');
    const leaveFirst = startAfresh();
    expect(answers.get('kept')).toBeUndefined();
    answers.set('first', 'seen once');
    leaveFirst();
    const leaveSecond = startAfresh();
    expect(answers.keys()).toEqual([]);
    leaveSecond();
    expect(answers.keys()).toEqual(['kept']);
  });

  test('keeps its own memory while a later one comes and goes', () => {
    const kept = perStart(counter());
    const leaveEarlier = startAfresh();
    expect(kept()).toBe(2);
    const leaveLater = startAfresh();
    expect(kept()).toBe(3);
    leaveLater();
    expect(kept()).toBe(2);
    leaveEarlier();
    expect(kept()).toBe(1);
  });

  test('may end before a later one does', () => {
    const kept = perStart(counter());
    const leaveEarlier = startAfresh();
    const leaveLater = startAfresh();
    expect(kept()).toBe(2);
    leaveEarlier();
    expect(kept()).toBe(2);
    leaveLater();
    expect(kept()).toBe(1);
  });
});

describe('a fresh install', () => {
  test('begins without the files of the one before', () => {
    const file = perInstall(counter());
    const kept = perStart(counter());
    const goBack = installAfresh();
    expect([file(), kept()]).toEqual([2, 2]);
    goBack();
    expect([file(), kept()]).toEqual([1, 1]);
  });

  test('an app that starts again still has its files', () => {
    const file = perInstall(counter());
    const kept = perStart(counter());
    const goBack = startAfresh();
    expect([file(), kept()]).toEqual([1, 2]);
    goBack();
  });
});
