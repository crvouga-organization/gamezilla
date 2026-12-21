import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const readPkgCss = (relPath: string): string =>
  readFileSync(join(import.meta.dirname, '../..', relPath), 'utf8');

test('semantic placeholder CSS only matches skeleton width values, never Avatar data-placeholder="true"', () => {
  const css = readPkgCss('ui-semantic-client-ts/src/private-layout.css');
  expect(css).not.toMatch(/\[data-placeholder\]/);
  expect(css).toContain('[data-placeholder="short"]');
  expect(css).toContain('[data-placeholder="medium"]');
  expect(css).toContain('[data-placeholder="long"]');
});

test('compact SpaceBar reserves inline room for the session sync indicator so SpaceNameSettings does not shift', () => {
  const css = readPkgCss(
    'space-ui-client-ts/src/space-shell/space-shell.module.css'
  );
  expect(css).toMatch(
    /\.shell\[data-layout="compact"\]\s+\.sessionStatus\[data-has-session="true"\]\s*\{[^}]*min-inline-size:\s*var\(--ui-space-4\)/s
  );
});
