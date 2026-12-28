import { expect, spyOn, test } from 'bun:test';
import { commitNavigation } from '../src/semantic-navigation';

test.each(['destination', 'within-page'] as const)(
  'navigation focus when committing a %s change',
  (scope) => {
    const control = document.createElement('input');
    document.body.append(control);
    try {
      control.focus();
      expect(document.activeElement).toBe(control);
      let commits = 0;
      commitNavigation(scope, () => {
        commits += 1;
        expect(document.activeElement === control).toBe(
          scope === 'within-page'
        );
      });
      expect(commits).toBe(1);
    } finally {
      control.remove();
    }
  }
);

test('a keyboard handoff only restores focus that was held and then lost', () => {
  const replacement = document.createElement('button');
  const other = document.createElement('button');
  document.body.append(replacement, other);
  try {
    let commits = 0;
    const replay = (hadFocus: boolean) =>
      commitNavigation(
        'within-page',
        () => {
          commits++;
        },
        { replacement, restoreTo: hadFocus ? replacement : null }
      );
    replay(false);
    expect(document.activeElement).not.toBe(replacement);
    replay(true);
    expect(document.activeElement).toBe(replacement);
    other.focus();
    replay(true);
    expect(document.activeElement).toBe(other);
    expect(commits).toBe(2);
  } finally {
    replacement.remove();
    other.remove();
  }
});

test('a handoff respects focus moved by the action itself', () => {
  const replacement = document.createElement('button');
  const input = document.createElement('input');
  document.body.append(replacement, input);
  try {
    commitNavigation('within-page', () => input.focus(), {
      replacement,
      restoreTo: replacement,
    });
    expect(document.activeElement).toBe(input);
  } finally {
    replacement.remove();
    input.remove();
  }
});

test('a tab selecting itself during replay returns focus to the last control without scrolling', () => {
  const replacement = document.createElement('button');
  const restoreTo = document.createElement('button');
  document.body.append(replacement, restoreTo);
  const move = spyOn(restoreTo, 'focus');
  try {
    commitNavigation('within-page', () => replacement.focus(), {
      replacement,
      restoreTo,
    });
    expect(move).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(restoreTo);
  } finally {
    move.mockRestore();
    replacement.remove();
    restoreTo.remove();
  }
});
