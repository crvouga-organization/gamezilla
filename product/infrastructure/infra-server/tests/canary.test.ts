import { expect, test } from 'bun:test';
import {
  compareCanaryToBaseline,
  DEFAULT_CANARY_POLICY,
  isReadinessBody,
  measureWindow,
  type ProbeWindow,
} from '@libs/infra-server-ts/canary';

function windowOf(partial: Partial<ProbeWindow>): ProbeWindow {
  return {
    total: 4,
    failures: 0,
    errorRate: 0,
    latenciesMs: [50],
    p95Ms: 50,
    ...partial,
  };
}

test('isReadinessBody accepts passing readiness documents and rejects shallow or failing ones', () => {
  expect(
    isReadinessBody({
      status: 'pass',
      checks: {
        'postgres:responseTime': [{ status: 'pass', observedValue: 8 }],
      },
    })
  ).toBe(true);
  expect(isReadinessBody({ status: 'ok' })).toBe(false);
  expect(isReadinessBody({ status: 'pass', checks: {} })).toBe(false);
  expect(isReadinessBody({ status: 'pass', checks: { db: [] } })).toBe(false);
  expect(
    isReadinessBody({
      status: 'fail',
      checks: { db: [{ status: 'fail' }] },
    })
  ).toBe(false);
  expect(
    isReadinessBody({
      status: 'pass',
      checks: { db: [{ status: 'fail' }] },
    })
  ).toBe(false);
});

test('measureWindow aggregates error rate, latencies, and p95 across samples', async () => {
  let clock = 1000;
  const durations = [20, 40, 200, 10];
  let call = 0;
  const waits: number[] = [];
  const win = await measureWindow(
    {
      probe: async () => {
        const idx = call++;
        clock += durations[idx] ?? 10;
        return idx !== 2;
      },
      sleep: async (ms) => {
        waits.push(ms);
      },
      now: () => clock,
    },
    ['https://app.test/api/health/ready'],
    { samples: 4, intervalMs: 500, probeTimeoutMs: 5000 }
  );
  expect(waits).toEqual([500, 500, 500]);
  expect(win.total).toBe(4);
  expect(win.failures).toBe(1);
  expect(win.errorRate).toBe(0.25);
  expect(win.latenciesMs).toEqual([10, 20, 40, 200]);
  expect(win.p95Ms).toBe(200);
});

test('measureWindow keeps warm-up failures but not warm-up start-up time (issue #3377)', async () => {
  let clock = 0;
  const url = 'https://a.test/api/health/ready';
  const durations = [3000, 40, 50];
  let call = 0;
  const win = await measureWindow(
    {
      probe: async () => {
        const index = call++;
        clock += durations[index] ?? 0;
        return index !== 0;
      },
      sleep: async () => {},
      now: () => clock,
    },
    [url],
    { samples: 3, warmupSamples: 1, intervalMs: 0, probeTimeoutMs: 5000 }
  );
  expect(win.total).toBe(3);
  expect(win.failures).toBe(1);
  expect(win.latenciesMs).toEqual([40, 50]);
  const urls = [url];
  const cold = compareCanaryToBaseline(
    windowOf({ p95Ms: 200, latenciesMs: [200] }),
    windowOf({
      total: 9,
      latenciesMs: [3000, 2900, 40, 50, 60, 70],
      p95Ms: 3000,
    }),
    DEFAULT_CANARY_POLICY
  );
  expect(cold.ok).toBe(false);
  await expect(
    measureWindow({ probe: async () => true, sleep: async () => {} }, urls, {
      samples: 1,
      warmupSamples: 1,
      intervalMs: 0,
      probeTimeoutMs: 5000,
    })
  ).rejects.toThrow('warm-up');
});

test('compareCanaryToBaseline passes healthy canaries and rejects error or latency regressions', () => {
  const pass = compareCanaryToBaseline(
    windowOf({ p95Ms: 40 }),
    windowOf({ p95Ms: 90 }),
    DEFAULT_CANARY_POLICY
  );
  expect(pass.ok).toBe(true);

  const errorRegression = compareCanaryToBaseline(
    windowOf({ total: 4, failures: 0, errorRate: 0 }),
    windowOf({ total: 4, failures: 1, errorRate: 0.25 }),
    DEFAULT_CANARY_POLICY
  );
  expect(errorRegression.ok).toBe(false);

  const latencyRegression = compareCanaryToBaseline(
    windowOf({ p95Ms: 100, latenciesMs: [100] }),
    windowOf({ p95Ms: 1200, latenciesMs: [1200, 1200, 1200, 1200] }),
    DEFAULT_CANARY_POLICY
  );
  expect(latencyRegression.ok).toBe(false);

  const ceilingBreach = compareCanaryToBaseline(
    windowOf({ p95Ms: 2500, latenciesMs: [2500] }),
    windowOf({ p95Ms: 4200, latenciesMs: [4200, 4200, 4200, 4200] }),
    DEFAULT_CANARY_POLICY
  );
  expect(ceilingBreach.ok).toBe(false);
});

test('compareCanaryToBaseline tolerates a lone slow probe but not a sustained slowdown (issue #2022)', () => {
  const baseline = windowOf({ p95Ms: 277, latenciesMs: [250, 277] });
  const loneOutlier = compareCanaryToBaseline(
    baseline,
    windowOf({
      total: 8,
      latenciesMs: [240, 250, 260, 270, 280, 290, 300, 1331],
      p95Ms: 1331,
    }),
    DEFAULT_CANARY_POLICY
  );
  expect(loneOutlier.ok).toBe(true);

  const sustained = compareCanaryToBaseline(
    baseline,
    windowOf({
      total: 8,
      latenciesMs: [240, 250, 260, 270, 280, 290, 1300, 1331],
      p95Ms: 1331,
    }),
    DEFAULT_CANARY_POLICY
  );
  expect(sustained.ok).toBe(false);
});

test('measureWindow excludes non-latencyUrls duration from p95 while still counting their failures (issue #3678)', async () => {
  const ready = 'https://app.test/api/health/ready';
  const manifest = 'https://app.test/artifact-provenance.json';
  let clock = 0;
  let round = 0;
  const win = await measureWindow(
    {
      probe: async (url) => {
        const started = clock;
        await Promise.resolve();
        if (url === manifest) {
          await Promise.resolve();
          await Promise.resolve();
          clock = Math.max(clock, started + 1400);
          return round !== 1;
        }
        clock = Math.max(clock, started + 190);
        round += 1;
        return true;
      },
      sleep: async () => {},
      now: () => clock,
    },
    [ready, manifest],
    {
      samples: 2,
      intervalMs: 0,
      probeTimeoutMs: 5000,
      latencyUrls: [ready],
    }
  );
  expect(win.total).toBe(4);
  expect(win.failures).toBe(1);
  expect(win.errorRate).toBe(0.25);
  expect(win.latenciesMs).toEqual([190, 190]);
  expect(win.p95Ms).toBe(190);
  await expect(
    measureWindow(
      { probe: async () => true, sleep: async () => {} },
      [ready, manifest],
      { samples: 1, intervalMs: 0, probeTimeoutMs: 5000, latencyUrls: [] }
    )
  ).rejects.toThrow('latency targets');
  await expect(
    measureWindow({ probe: async () => true, sleep: async () => {} }, [ready], {
      samples: 1,
      intervalMs: 0,
      probeTimeoutMs: 5000,
      latencyUrls: [manifest],
    })
  ).rejects.toThrow('latency targets');
});
