import { expect, test } from 'bun:test';
import { join } from 'node:path';

const lobby = await Bun.file(
  join(import.meta.dir, '..', 'src', 'game-lobby', 'game-lobby.module.css')
).text();

test('a menu-width lobby that holds a setup board widens so the board has room', () => {
  const rule = lobby
    .split('}')
    .find((body) =>
      body.includes(
        '.screen[data-measure="menu"]:has([data-place="private-setup"])'
      )
    );
  expect(rule).toContain('max-width: var(--ui-max-width-space)');
});
