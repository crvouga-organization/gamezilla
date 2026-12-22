import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { startPlayer } from '../src/player-process';
import { withScratchFolder } from '../src/scratch-folder';

test('the log of a player keeps its start and its end and stays small', async () => {
  const log = await withScratchFolder(async (folder) => {
    const player = startPlayer({
      group: { name: 'loud', home: '', preloads: [], load: async () => [] },
      entry: join(import.meta.dir, 'loud-player.ts'),
      request: null,
      folder,
      name: 'loud',
    });
    expect(await player.exited).toBe(0);
    return Bun.file(join(folder, 'loud.log')).text();
  });
  expect(log.length).toBeLessThan(201_000);
  expect(log).toContain('line 0 .');
  expect(log).toContain('line 9999 .');
  expect(log).toContain('characters left out');
  expect(log).toContain('1 pass');
}, 60_000);
