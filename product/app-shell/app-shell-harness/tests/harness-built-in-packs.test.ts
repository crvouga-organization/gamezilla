import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { BUNDLED_OWNER_ID } from '@product/game-puzzle-shared/bundled-content';
import { openHarness } from './open-app-harness';

// regression: numberlink-play-waits-for-unseeded-built-in-packs
test('the app harness seeds Numberlink built-in packs so Play can finish loading', async () => {
  await using s = await openHarness();
  const rows = await s.read((world) =>
    world.harness.serverSql.sqlClient.query(sql<{ id: string }>`
      SELECT id FROM puzzle_content_publications
      WHERE game_id = ${'numberlink'}
        AND owner_id = ${BUNDLED_OWNER_ID}
        AND kind = ${'pack'}
        AND status = ${'published'}
        AND deleted_at IS NULL
    `)
  );
  expect(rows.length).toBeGreaterThan(0);
});
