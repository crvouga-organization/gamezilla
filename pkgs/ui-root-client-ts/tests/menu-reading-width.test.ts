import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

test('a desktop menu section keeps its rows to a reading width', () => {
  const css = readFileSync(
    new URL('../src/screen-layouts.module.css', import.meta.url),
    'utf8'
  );
  const rule = /\.sectionAside \{[^}]*grid-template-columns:([^;]+);/.exec(
    css
  )?.[1];
  expect(rule).toBeDefined();
  expect(rule).not.toContain('1fr');
  const cap = /minmax\(0, (\d+)px\)/.exec(rule ?? '')?.[1];
  expect(Number(cap)).toBeLessThanOrEqual(720);
});
