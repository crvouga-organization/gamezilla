import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const STYLESHEETS = [
  'platform/ui/ui-client/src/app-bar/bar-surface.module.css',
  'platform/ui/ui-semantic-client/src/private-layout.css',
  'product/play/game-ui-client/src/game-lobby/game-lobby.module.css',
  'product/play/game-ui-client/src/game-player-rail/game-player-rail.module.css',
  'product/play/game-ui-client/src/game-session-layout/fixed-stage.module.css',
  'product/play/game-ui-client/src/game-session-layout/game-session-layout.module.css',
];

function readStyles(path: string): string {
  return readFileSync(
    join(import.meta.dirname, '../../../..', path),
    'utf8'
  ).replace(/\/\*[\s\S]*?\*\//g, '');
}

function splitOutsideBrackets(text: string, separator: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of text) {
    if (char === '(' || char === '[') depth++;
    if (char === ')' || char === ']') depth--;
    if (depth === 0 && separator.test(char)) {
      parts.push(current);
      current = '';
    } else current += char;
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

function unnamedSubjectsBelowHas(css: string): string[] {
  const broad: string[] = [];
  for (const [, prelude = ''] of css.matchAll(/([^{};]*:has\([^{};]*)\{/g)) {
    for (const selector of splitOutsideBrackets(prelude, /,/)) {
      const compounds = splitOutsideBrackets(selector, /[\s>+~]/);
      const subject = (compounds.pop() ?? '').replace(
        /:(?:not|has)\((?:[^()]|\([^()]*\))*\)/g,
        ''
      );
      if (compounds.join(' ').includes(':has(') && !/[.[#]/.test(subject))
        broad.push(selector.replace(/\s+/g, ' '));
    }
  }
  return broad;
}

test('only an unnamed subject below an ancestor :has() can restyle a whole screen per insertion', () => {
  expect(
    unnamedSubjectsBelowHas(`
      .a:has(> button) > :not(button) {}
      .b:has(.c) > *, .b:has(.c) .named {}
      .d:not(:has(> .e)) > :first-child {}
      .f:has(.g) > :where([data-seat-item]) {}
      .h > :has(.i) {}
    `)
  ).toEqual([
    '.a:has(> button) > :not(button)',
    '.b:has(.c) > *',
    '.d:not(:has(> .e)) > :first-child',
  ]);
});

// regression: game-screen-has-restyles-every-insertion
test.each(STYLESHEETS)('%s names what an ancestor :has() styles', (path) => {
  expect(unnamedSubjectsBelowHas(readStyles(path))).toEqual([]);
});

test('seat and lobby state comes from attributes, not from searching descendants', () => {
  const rail = readStyles(
    'product/play/game-ui-client/src/game-player-rail/game-player-rail.module.css'
  );
  expect(rail).not.toMatch(/:has\([^)]*\.chipTrailing/);
  const lobby = readStyles(
    'product/play/game-ui-client/src/game-lobby/game-lobby.module.css'
  );
  expect(lobby).not.toContain(':has(> .dock)');
});
