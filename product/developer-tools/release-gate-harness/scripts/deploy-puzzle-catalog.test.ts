import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  requireRecord,
  requireStringRecord,
} from '@platform/workspace-cli-harness/checked-json';
import { readTurboTasks } from '@platform/workspace-cli-harness/turbo-config';

type Task = {
  readonly cache?: boolean;
  readonly dependsOn?: readonly string[];
};

const ROOT = join(import.meta.dirname, '../../../..');

test('Release initializes the puzzle catalog after migration and before shipping', () => {
  const tasks: Readonly<Record<string, Task>> = readTurboTasks(ROOT);
  const initialize = tasks['@product/chess-puzzle-server#initialize:catalog'];
  expect(initialize?.cache).toBe(false);
  expect(initialize?.dependsOn).toContain(
    '@product/app-shell-server#migrate:schema'
  );
  expect(tasks['@apps/stack#release:data']?.dependsOn).toContain(
    '@product/chess-puzzle-server#initialize:catalog'
  );
  expect(tasks['@apps/stack#release:prepare']?.dependsOn).not.toContain(
    '@product/chess-puzzle-server#initialize:catalog'
  );
  const manifest = requireRecord(
    JSON.parse(
      readFileSync(
        join(ROOT, 'product/games/chess/chess-puzzle-server/package.json'),
        'utf8'
      )
    ),
    'chess-puzzle-server package.json'
  );
  const scripts = requireStringRecord(
    manifest['scripts'],
    'chess-puzzle-server scripts'
  );
  expect(scripts['initialize:catalog']).toBe(
    'bun run scripts/initialize-puzzle-catalog.ts'
  );
});
