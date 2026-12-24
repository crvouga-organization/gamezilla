import { describe, expect, test } from 'bun:test';
import { requireTelemetryArchive } from '@product/infra-observability-server/metric-archive-source';
import { cachedMetricSource } from '@product/infra-observability-server/metric-cache';
import type { MetricSource } from '@platform/observability-archive-shared/metric-archive';
import type { TimeWindow } from '@platform/observability-archive-shared/metric-selector';
import { gauge } from './metric-fixtures';

const POINTS = [
  ...gauge({ name: 'a', environment: 'prd', points: [{ atMs: 50, value: 1 }] }),
  ...gauge({ name: 'b', environment: 'prd', points: [{ atMs: 60, value: 2 }] }),
];

function counting() {
  const asked: { window: TimeWindow; names: readonly string[] }[] = [];
  const source: MetricSource = {
    points: async (window, names) => {
      asked.push({ window, names });
      if (names.includes('broken')) throw new Error('store down');
      return POINTS.filter((p) => names.includes(p.name));
    },
  };
  return { asked, source };
}

describe('a cached metric source', () => {
  test('reads a metric once for every window inside one it already read', async () => {
    const { asked, source } = counting();
    const cached = cachedMetricSource(source);
    expect(await cached.points({ fromMs: 0, toMs: 100 }, ['a'])).toHaveLength(
      1
    );
    await cached.points({ fromMs: 90, toMs: 100 }, ['a']);
    await cached.points({ fromMs: 0, toMs: 100 }, ['a', 'b', 'a']);
    expect(asked.map((a) => a.names)).toEqual([['a'], ['b']]);
  });

  test('widens to cover a longer window, and forgets a read that failed', async () => {
    const { asked, source } = counting();
    const cached = cachedMetricSource(source);
    await cached.points({ fromMs: 50, toMs: 100 }, ['a']);
    await cached.points({ fromMs: 0, toMs: 100 }, ['a']);
    expect(asked.map((a) => a.window)).toEqual([
      { fromMs: 50, toMs: 100 },
      { fromMs: 0, toMs: 100 },
    ]);
    await expect(
      cached.points({ fromMs: 0, toMs: 1 }, ['broken'])
    ).rejects.toThrow('store down');
    await expect(
      cached.points({ fromMs: 0, toMs: 1 }, ['broken'])
    ).rejects.toThrow('store down');
    expect(asked.filter((a) => a.names.includes('broken'))).toHaveLength(2);
  });
});

test('the archive says which S3 settings it is missing', () => {
  expect(() =>
    requireTelemetryArchive(
      { S3_ACCESS_KEY_ID: 'k', S3_BUCKET: 'b' },
      { fetch: async () => new Response('') }
    )
  ).toThrow('S3_SECRET_ACCESS_KEY, S3_ENDPOINT, S3_REGION are not set');
});
