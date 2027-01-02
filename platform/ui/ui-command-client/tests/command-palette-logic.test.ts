import { describe, expect, test } from 'bun:test';
import type { RegisteredCommand } from '@platform/ui-client/types';
import {
  buildPaletteRows,
  DEFAULT_CATEGORY,
  groupPaletteRows,
  RECENT_SECTION_TITLE,
  selectableRows,
} from '@platform/ui-command-client/command-palette-filter';
import {
  formatShortcutToken,
  shortcutTokens,
} from '@platform/ui-command-client/command-palette-kbd';
import {
  clampPaletteSelection,
  nextPaletteSelection,
} from '@platform/ui-command-client/command-palette-keyboard';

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

describe('buildPaletteRows', () => {
  test('empty query lists Recent first, then categories sorted with a default bucket', () => {
    const { rows, selectableCount } = buildPaletteRows(COMMANDS, '', [
      'theme',
      'missing',
      'hidden',
    ]);
    expect(selectableCount).toBe(4);
    const headers = rows.filter((r) => r.kind === 'header').map((r) => r.title);
    expect(headers).toEqual([RECENT_SECTION_TITLE, 'Account', 'Spaces']);
    const ids = selectableRows(rows).map((r) => r.command.id);
    expect(ids).toEqual(['theme', 'sign-out', 'join-space', 'new-space']);
    expect(ids).not.toContain('hidden');
  });

  test('no history means no Recent section; uncategorised commands lead under the default bucket', () => {
    const { rows } = buildPaletteRows(COMMANDS, '', []);
    expect(rows[0]).toMatchObject({ kind: 'header', title: DEFAULT_CATEGORY });
    expect(rows[1]).toMatchObject({ kind: 'item', key: 'theme' });
  });

  test('query fuzzy-filters, ranks within category, and exposes match ranges', () => {
    const { rows, selectableCount } = buildPaletteRows(COMMANDS, 'space', [
      'theme',
    ]);
    const items = selectableRows(rows);
    expect(selectableCount).toBe(2);
    expect(items.map((r) => r.command.id).sort()).toEqual([
      'join-space',
      'new-space',
    ]);
    expect(rows.filter((r) => r.kind === 'header').map((r) => r.title)).toEqual(
      ['Spaces']
    );
    expect(items[0]?.matchRanges.length).toBeGreaterThan(0);
    expect(buildPaletteRows(COMMANDS, 'zzzz', []).rows).toEqual([]);
  });

  test('keywords participate in search', () => {
    const ids = selectableRows(
      buildPaletteRows(COMMANDS, 'create', []).rows
    ).map((r) => r.command.id);
    expect(ids).toEqual(['new-space']);
  });

  test('groupPaletteRows folds rows back into sections', () => {
    const groups = groupPaletteRows(
      buildPaletteRows(COMMANDS, '', ['theme']).rows
    );
    expect(groups.map((g) => [g.title, g.commands.length])).toEqual([
      [RECENT_SECTION_TITLE, 1],
      ['Account', 1],
      ['Spaces', 2],
    ]);
  });
});

describe('palette keyboard math', () => {
  test('nextPaletteSelection wraps arrows / Tab and jumps Home / End', () => {
    const count = 3;
    const nav = (k: string, current: number, shiftKey = false) =>
      nextPaletteSelection({ key: { key: k, shiftKey }, current, count });
    expect(nav('ArrowDown', 2)).toBe(0);
    expect(nav('ArrowUp', 0)).toBe(2);
    expect(nav('Tab', 2)).toBe(0);
    expect(nav('Tab', 0, true)).toBe(2);
    expect(nav('Home', 2)).toBe(0);
    expect(nav('End', 0)).toBe(2);
    expect(nav('Enter', 0)).toBeNull();
    expect(
      nextPaletteSelection({
        key: { key: 'ArrowDown', shiftKey: false },
        current: 0,
        count: 0,
      })
    ).toBeNull();
  });

  test('clampPaletteSelection', () => {
    expect(clampPaletteSelection(5, 3)).toBe(2);
    expect(clampPaletteSelection(-2, 3)).toBe(0);
    expect(clampPaletteSelection(1, 0)).toBe(0);
  });
});

test('shortcutTokens renders human key caps', () => {
  expect(shortcutTokens('shift+k')).toEqual(['⇧', 'K']);
  expect(shortcutTokens('ctrl+escape')).toEqual(['Ctrl', 'Esc']);
  expect(shortcutTokens('')).toEqual([]);
  expect(['⌘', 'Ctrl']).toContain(formatShortcutToken('mod'));
  expect(formatShortcutToken('F5')).toBe('F5');
});
