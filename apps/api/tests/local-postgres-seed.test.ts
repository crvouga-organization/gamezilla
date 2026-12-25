import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { BuiltInPackSeeder } from '@apps/api/scripts/built-in-pack-seeder';
import {
  localChessPuzzleLoadFileRoot,
  localSeeders,
} from '@apps/api/scripts/run-local-postgres-seed';
import { resolveChessPuzzlesLoadFilePath } from '@product/chess-puzzle-server/load-file';

// regression: bun-dev-chess-puzzle-load-file-root
test('the local stack seeds from the chess puzzle server load file', async () => {
  const expectedRoot = join(
    import.meta.dir,
    '../../../product/games/chess/chess-puzzle-server'
  );
  const root = localChessPuzzleLoadFileRoot();

  expect(root).toBe(expectedRoot);
  expect(await Bun.file(resolveChessPuzzlesLoadFilePath(root)).exists()).toBe(
    true
  );
});

// regression: local-stack-lacks-built-in-packs
test('the local stack seeds the built-in packs a release publishes', () => {
  expect(
    localSeeders().some((seeder) => seeder instanceof BuiltInPackSeeder)
  ).toBe(true);
});
