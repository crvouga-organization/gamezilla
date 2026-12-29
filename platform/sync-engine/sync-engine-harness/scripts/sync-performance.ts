// @io-wall-ok clock process platform
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { createSqlWatchRegistry } from '@platform/sync-engine-client/shared-watch-registry';
import { openPerformanceFixture } from '@platform/sync-engine-harness/sync-performance-fixture';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';

async function measure(name: string, run: () => unknown) {
  for (let i = 0; i < 10; i++) await run();
  const samples = [];
  const heapBefore = process.memoryUsage().heapUsed;
  const cpuStart = process.cpuUsage();
  for (let i = 0; i < 100; i++) {
    const start = Bun.nanoseconds();
    await run();
    samples.push((Bun.nanoseconds() - start) / 1e6);
  }
  const cpu = process.cpuUsage(cpuStart);
  samples.sort((a, b) => a - b);
  return {
    name,
    samples: samples.length,
    p50Ms: samples[49],
    p95Ms: samples[94],
    p99Ms: samples[98],
    maxMs: samples[99],
    cpuMs: (cpu.user + cpu.system) / 1000,
    heapDeltaBytes: process.memoryUsage().heapUsed - heapBefore,
  };
}

async function measureWatchReads(db: SqlClient) {
  const registry = createSqlWatchRegistry({
    db,
    bus: createTableChangeBus(),
    timers: createHarnessClock().timers,
    scheduleNotify: undefined,
  });
  const watch = registry.watch(sql<{ id: string }>`SELECT id FROM notes`);
  const ready = Promise.withResolvers<void>();
  const stop = watch.subscribe(ready.resolve);
  try {
    await ready.promise;
    return await measure('watch-snapshot-and-hydration-x100', () => {
      for (let i = 0; i < 100; i++) {
        if (!watch.getHydrated() || watch.getSnapshot().length !== 1000)
          throw new Error('Expected all 1000 notes in the hydrated watch');
      }
    });
  } finally {
    stop();
  }
}

const fixture = await openPerformanceFixture();
try {
  const results = [
    await measure('hash', fixture.hash),
    await measure('hash-merge-rebase', fixture.merge),
    await measureWatchReads(fixture.db),
  ];
  process.stdout.write(
    `${JSON.stringify(
      {
        runtime: Bun.version,
        platform: process.platform,
        arch: process.arch,
        rows: 1000,
        bytes: 1024 * 1024,
        pendingWrites: 100,
        interpretation:
          'Local benchmark samples, not fleet or low-end-device SLO compliance. Heap delta is not peak allocation.',
        targets: { mergeP95Ms: 150, mergeP99Ms: 300, synchronousSliceP99Ms: 8 },
        results,
      },
      null,
      2
    )}\n`
  );
} finally {
  await fixture.db.disconnect();
}
