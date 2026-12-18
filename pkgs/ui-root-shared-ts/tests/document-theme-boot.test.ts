import { expect, test } from 'bun:test';
import { COLOR_PALETTES } from '@pkgs/ui-root-shared-ts/color-palette';
import {
  THEME_PREFERENCE_STORAGE_KEY,
  THEME_PREFERENCE_VALUE_ATTR,
} from '@pkgs/ui-root-shared-ts/colors-types';
import {
  documentThemeBootScript,
  scriptLiteral,
} from '@pkgs/ui-root-shared-ts/document-palette';

test('script literals keep their value without script breakout characters', () => {
  const hostile = '</script><SCRIPT>\u2028\u2029"\'\\\n\u0000';
  const literal = scriptLiteral(hostile);
  expect(JSON.parse(literal)).toBe(hostile);
  expect(literal.includes('<')).toBe(false);
  expect(literal.includes('>')).toBe(false);
  expect(literal.includes('\u2028')).toBe(false);
  expect(literal.includes('\u2029')).toBe(false);
  expect(literal.includes('\n')).toBe(false);
  expect(literal.includes('\u0000')).toBe(false);
});

test('theme boot script embeds constants inside one script element', () => {
  const script = documentThemeBootScript();
  const page = `<script>${script}</script>`;
  expect(script).toContain(scriptLiteral(THEME_PREFERENCE_STORAGE_KEY));
  expect(script).toContain(scriptLiteral(THEME_PREFERENCE_VALUE_ATTR));
  expect(script).toContain(scriptLiteral(COLOR_PALETTES.dark.background));
  expect(script).toContain(scriptLiteral(COLOR_PALETTES.light.background));
  expect(page.match(/<script\b/gi)).toEqual(['<script']);
  expect(page.match(/<\/script>/gi)).toEqual(['</script>']);
});
