import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { writeTelemetryDocument } from '@platform/observability-archive-shared/telemetry-archive';
import { productionTraceStore } from '../src/production-source';

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);

test('the production source reads the archive of the named environment', async () => {
  const store = new ObjectStoreImplInMemory();
  await writeTelemetryDocument(store, {
    environment: 'prd',
    signal: 'traces',
    atMs: NOW - 60_000,
    id: 'one',
    body: new TextEncoder().encode(
      JSON.stringify({
        traceId: '11'.repeat(16),
        spanId: '22'.repeat(8),
        name: 'worker.fetch',
        startTimeMs: NOW - 61_000,
        durationMs: 3,
      })
    ),
  });
  const traces = productionTraceStore(
    { environment: 'prd', store, missing: [] },
    () => NOW
  );
  expect(traces.source).toBe('archive:prd');
  expect((await traces.getTrace('11'.repeat(16)))?.spans).toHaveLength(1);
});

test('missing object store settings are named instead of failing later', () => {
  expect(() =>
    productionTraceStore(
      {
        environment: 'prd',
        store: null,
        missing: ['S3_BUCKET', 'S3_ENDPOINT'],
      },
      () => NOW
    )
  ).toThrow(
    /the telemetry archive needs S3_BUCKET, S3_ENDPOINT.*ops-diagnostics\.yml.*trace_ids/
  );
  expect(() => productionTraceStore(undefined, () => NOW)).toThrow('bun obs');
});

test('the package entry refuses --source prod without the launcher and exits 3', () => {
  const run = spawnSync(
    'bun',
    [join(import.meta.dir, '../src/cli-io.ts'), 'last', '--source', 'prod'],
    { encoding: 'utf8', env: { ...process.env, OBS_READONLY_DATABASE_URL: '' } }
  );
  expect(run.status).toBe(3);
  expect(run.stderr).toContain('source: prod');
  expect(run.stderr).toContain('store unavailable');
  expect(run.stderr).toContain('bun obs');
});
