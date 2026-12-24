import { expect, test } from 'bun:test';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import { observeWorkerBeats } from '@product/synthetic-population-harness/population-worker';
import { workerNow } from '@product/synthetic-population-harness/worker-clock';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import { openHarness } from './open-synthetic-population-harness';

// regression: wall-clock-worker-observation-times-out
test('the worker endpoints record every five-second beat through fifteen minutes', async () => {
  await using world = await openHarness();
  const seen: number[] = [];
  await world.apply(
    scenarioAction({
      name: 'observeRecordedWorkerBeats',
      act: async (s) => {
        await observeWorkerBeats(s, 15 * 60_000, async () => {
          const now = workerNow(s.harness.clock);
          if (seen.length > 0) {
            const [latest] = await s.harness.serverSql.sqlClient.query(
              sql<{
                at: string | Date;
              }>`SELECT MAX(heartbeat_at) AS "at" FROM population_workers WHERE deleted_at IS NULL`
            );
            expect(new Date(present(latest, 'latest').at).getTime()).toBe(now);
          }
          seen.push(now);
        });
      },
    })
  );
  expect(seen.map((instant) => instant - present(seen[0], 'seen[0]'))).toEqual(
    Array.from({ length: 181 }, (_, index) => index * 5_000)
  );
});
