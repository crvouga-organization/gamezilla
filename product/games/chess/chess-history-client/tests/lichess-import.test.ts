import { expect, test } from 'bun:test';

test('the browser importer has no path to match results, rating or progression modules', async () => {
  const bundle = await Bun.build({
    entrypoints: [
      import.meta.resolveSync('../src/lichess-import.ts'),
      import.meta.resolveSync('../src/lichess-copies.ts'),
    ],
    target: 'browser',
    metafile: true,
  });
  expect(bundle.success).toBe(true);
  const inputs = Object.keys(bundle.metafile?.inputs ?? {});
  expect(inputs.some((file) => file.endsWith('/lichess-import.ts'))).toBe(true);
  expect(inputs.some((file) => file.endsWith('/lichess-copies.ts'))).toBe(true);
  expect(
    inputs.filter((file) =>
      /rating|leaderboard|streak|achievement|scoring|game-session|sync-engine|-server\//.test(
        file
      )
    )
  ).toEqual([]);
});
