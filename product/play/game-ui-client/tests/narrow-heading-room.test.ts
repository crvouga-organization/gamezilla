import { expect, test } from 'bun:test';
import { join } from 'node:path';

const src = join(import.meta.dir, '..', 'src');
const screen = await Bun.file(
  join(src, 'game-screen', 'game-screen.module.css')
).text();
const facts = await Bun.file(join(src, 'game-facts', 'index.tsx')).text();

test('a heading that wraps on the narrowest phones takes the height its lines need', () => {
  expect(screen).toMatch(
    /> \.heading\[data-game-heading\]:first-child:nth-child\(n\) \{\s*@container game-column \(width < 340px\) \{\s*flex-basis: auto;\s*\}\s*\}/
  );
});

test('the opponent fact wraps like any long fact so a short rail gives it a row', () => {
  const opponent = facts.split('testId="game-session-opponent"')[0] ?? '';
  expect(opponent.slice(opponent.lastIndexOf('<GameFact'))).toContain('wrap');
});
