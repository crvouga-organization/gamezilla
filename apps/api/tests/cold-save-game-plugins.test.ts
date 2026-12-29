import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { spawnOwned } from '@platform/dev-owner-server/dev-owner-spawn';

test('a cold product-server import does not evaluate game plugins', async () => {
  const child = spawnOwned(
    process.execPath,
    [
      '--no-env-file',
      join(import.meta.dir, 'cold-save-game-plugins.fixture.ts'),
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );
  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (chunk) => {
    stdout += String(chunk);
  });
  child.stderr?.on('data', (chunk) => {
    stderr += String(chunk);
  });
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  expect(code, stderr).toBe(0);
  const line = stdout.trim().split('\n').at(-1) ?? '';
  const result: unknown = JSON.parse(line);
  expect(result).toEqual({
    afterImport: { gamePlugins: 0, appSubs: 0, turnGames: 0 },
    afterTouch: { gamePlugins: 1, appSubs: 1, turnGames: 1 },
  });
}, 60_000);

test('cold pubsubTopics grants puzzle topics without evaluating game plugins', async () => {
  const child = spawnOwned(
    process.execPath,
    [
      '--no-env-file',
      join(import.meta.dir, 'cold-pubsub-game-plugins.fixture.ts'),
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );
  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (chunk) => {
    stdout += String(chunk);
  });
  child.stderr?.on('data', (chunk) => {
    stderr += String(chunk);
  });
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  expect(code, stderr).toBe(0);
  const line = stdout.trim().split('\n').at(-1) ?? '';
  const result: unknown = JSON.parse(line);
  expect(result).toEqual({
    topics: [
      'system:chess_puzzles',
      'system:game-puzzle-content',
      'system:game-puzzle-platform-content',
      'system:game-puzzle-authors-left',
    ],
    afterPubsubTopics: { gamePlugins: 0, appSubs: 0, turnGames: 0 },
    afterTouch: { gamePlugins: 1, appSubs: 1, turnGames: 1 },
  });
}, 60_000);
