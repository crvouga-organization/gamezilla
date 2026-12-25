import { expect, test } from 'bun:test';

test('the game plugin bundle does not statically import every game', async () => {
  const source = await Bun.file(
    new URL('../src/game-plugins-bundle.ts', import.meta.url)
  ).text();
  expect(source.includes('game-plugins.client')).toBe(false);
  expect(source.includes('@product/game-plugins-shared/game-plugins')).toBe(
    false
  );
  expect(source.includes('loadGamePluginsAcrossTurns')).toBe(true);
});
