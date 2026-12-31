import { expect, test } from 'bun:test';
import { join } from 'node:path';

const css = await Bun.file(
  join(
    import.meta.dir,
    '..',
    'src',
    'game-player-rail',
    'game-player-rail.module.css'
  )
).text();

test('a seat’s last fact gives way inside the seat with an ellipsis instead of running past it', () => {
  const rule = css
    .split('.chipFacts > [data-component="Badge"]:last-child {')
    .at(1);
  expect(rule).toBeDefined();
  expect(rule).toMatch(/^\s*flex: 0 1 auto;\s*min-width: var\(--ui-space-8\);/);
  expect(rule).toMatch(
    /& > span \{\s*overflow: hidden;\s*text-overflow: ellipsis;/
  );
});

// regression: seat-figure-pushed-the-safety-button
test('a figure that gains a digit grows into free room and leaves the button after it where it is', () => {
  expect(css).toMatch(/\.chipFacts \{[^}]*\n {2}width: 100%;/);
  const figure = css.split('.chipFacts > [data-component="GameSeatStat"] {')[1];
  expect(figure).toMatch(
    /^[^{]*& > :first-child \{[^}]*\}\s*&:has\(~ \[data-component="Button"\]\) \{\s*margin-inline-end: auto;/
  );
});
