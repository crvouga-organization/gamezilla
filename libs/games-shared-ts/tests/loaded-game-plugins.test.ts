import { expect, test } from 'bun:test';

test('each shared game module stays behind its own dynamic import', async () => {
  const source = await Bun.file(
    new URL('../src/loaded-game-plugins.ts', import.meta.url)
  ).text();
  expect(source.includes("from '@libs/chess-game-shared-ts/")).toBe(false);
  expect(
    source.includes("import('@libs/chess-game-shared-ts/chess-game')")
  ).toBe(true);
});
