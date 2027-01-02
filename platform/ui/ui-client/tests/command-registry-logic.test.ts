import { describe, expect, test } from 'bun:test';
import {
  findCommandForShortcut,
  matchOpenShortcut,
} from '@platform/ui-client/command-registry-shortcuts';
import {
  highlightSegments,
  rangesOfMatch,
} from '@platform/ui-client/highlighted-text';
import type { RegisteredCommand } from '@platform/ui-client/types';
import {
  commandSearchText,
  isCommandEnabled,
  isCommandVisible,
  normalizeShortcut,
} from '@platform/ui-client/types';
import { fuzzyMatch, mergeRanges } from '@platform/ui-shared/fuzzy-match';
import type { WebKeyboardEventLike } from '@platform/ui-shared/match';
import { isMacPlatform } from '@platform/ui-shared/match';

function cmd(
  id: string,
  title: string,
  extra: Partial<RegisteredCommand> = {}
): RegisteredCommand {
  return { id, title, run: () => {}, _version: 0, ...extra };
}

const COMMANDS: RegisteredCommand[] = [
  cmd('new-space', 'New space', { category: 'Spaces', keywords: ['create'] }),
  cmd('join-space', 'Join space', { category: 'Spaces' }),
  cmd('sign-out', 'Sign out', { category: 'Account', shortcut: 'mod+shift+q' }),
  cmd('theme', 'Toggle theme'),
  cmd('hidden', 'Hidden thing', { visible: false }),
];

const MOD: Partial<WebKeyboardEventLike> = isMacPlatform()
  ? { metaKey: true }
  : { ctrlKey: true };

function key(
  k: string,
  mods: Partial<WebKeyboardEventLike> = {}
): WebKeyboardEventLike {
  return {
    key: k,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    preventDefault() {},
    ...mods,
  };
}

describe('fuzzyMatch', () => {
  test('empty query matches everything with zero score', () => {
    expect(fuzzyMatch('', 'anything')).toEqual({ score: 0, ranges: [] });
  });

  test('subsequence match returns inclusive ranges; non-match is null', () => {
    const m = fuzzyMatch('nsp', 'new space');
    expect(m).not.toBeNull();
    expect(m?.ranges).toEqual([
      [0, 0],
      [4, 5],
    ]);
    expect(fuzzyMatch('xyz', 'new space')).toBeNull();
  });

  test('contiguous and word-start matches score higher', () => {
    const contiguous = fuzzyMatch('space', 'new space')?.score ?? 0;
    const scattered = fuzzyMatch('sae', 'new space')?.score ?? 0;
    expect(contiguous).toBeGreaterThan(scattered);
  });

  test('mergeRanges collapses overlapping and adjacent ranges', () => {
    expect(
      mergeRanges([
        [5, 6],
        [0, 1],
        [2, 3],
        [6, 8],
      ])
    ).toEqual([
      [0, 3],
      [5, 8],
    ]);
  });
});

describe('fuzzyMatch', () => {
  test('highlightSegments splits text around merged ranges', () => {
    expect(
      highlightSegments('abcdef', [
        [1, 2],
        [4, 4],
      ])
    ).toEqual([
      { text: 'a', bold: false },
      { text: 'bc', bold: true },
      { text: 'd', bold: false },
      { text: 'e', bold: true },
      { text: 'f', bold: false },
    ]);
    expect(highlightSegments('abc', [])).toEqual([
      { text: 'abc', bold: false },
    ]);
  });

  // regression: search-highlight-emphasises-the-rest
  test('rangesOfMatch emphasises what was typed, not what follows it', () => {
    expect(rangesOfMatch('@jordan_plays', 'JOR')).toEqual([[1, 3]]);
    expect(rangesOfMatch('@jordy', ' jor ')).toEqual([[1, 3]]);
    expect(rangesOfMatch('@jordan', '@jordan')).toEqual([[0, 6]]);
    expect(rangesOfMatch('@morgan', 'jor')).toEqual([]);
    expect(rangesOfMatch('@jordan', '  ')).toEqual([]);
    expect(
      highlightSegments('@jordan', rangesOfMatch('@jordan', 'jor'))
    ).toEqual([
      { text: '@', bold: false },
      { text: 'jor', bold: true },
      { text: 'dan', bold: false },
    ]);
  });
});

describe('command types', () => {
  test('normalizeShortcut accepts strings and objects', () => {
    expect(normalizeShortcut('mod+k')).toEqual({ keys: 'mod+k' });
    expect(normalizeShortcut({ keys: 'mod+k', platforms: ['web'] })).toEqual({
      keys: 'mod+k',
      platforms: ['web'],
    });
    expect(normalizeShortcut(undefined)).toBeUndefined();
  });

  test('commandSearchText joins title / subtitle / category / keywords lowercased', () => {
    expect(
      commandSearchText(
        cmd('a', 'New Space', { category: 'Spaces', keywords: ['Create'] })
      )
    ).toBe('new space spaces create');
  });

  test('enabled / visible defaults and function form', () => {
    expect(isCommandEnabled(cmd('a', 'A'))).toBe(true);
    expect(isCommandEnabled(cmd('a', 'A', { enabled: false }))).toBe(false);
    expect(isCommandEnabled(cmd('a', 'A', { enabled: () => false }))).toBe(
      false
    );
    expect(isCommandVisible(cmd('a', 'A'))).toBe(true);
    expect(isCommandVisible(cmd('a', 'A', { visible: false }))).toBe(false);
  });
});

describe('shortcuts', () => {
  test('matchOpenShortcut resolves mod to the platform modifier', () => {
    const specs = ['mod+k', 'mod+shift+p'];
    expect(matchOpenShortcut(key('k', MOD), specs)).toBe(true);
    expect(matchOpenShortcut(key('p', { ...MOD, shiftKey: true }), specs)).toBe(
      true
    );
    expect(matchOpenShortcut(key('k'), specs)).toBe(false);
    expect(matchOpenShortcut(key('k', { ...MOD, repeat: true }), specs)).toBe(
      false
    );
  });

  test('findCommandForShortcut skips disabled, hidden, and non-web bindings', () => {
    const like = key('q', { ...MOD, shiftKey: true });
    expect(findCommandForShortcut(COMMANDS, like)?.id).toBe('sign-out');
    expect(
      findCommandForShortcut(
        [cmd('x', 'X', { shortcut: 'mod+shift+q', enabled: false })],
        like
      )
    ).toBeUndefined();
    expect(
      findCommandForShortcut(
        [
          cmd('x', 'X', {
            shortcut: { keys: 'mod+shift+q', platforms: ['ios'] },
          }),
        ],
        like
      )
    ).toBeUndefined();
    expect(findCommandForShortcut(COMMANDS, key('k', MOD))).toBeUndefined();
  });
});
