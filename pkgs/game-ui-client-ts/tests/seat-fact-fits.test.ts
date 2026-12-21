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
