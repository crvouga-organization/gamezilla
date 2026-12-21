import { afterEach, expect, test } from 'bun:test';
import {
  createNoopMeter,
  type Meter,
  type MetricAttributes,
  metrics,
} from '@opentelemetry/api';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { installSyncPerformance } from '@pkgs/observability-root-shared-ts/metric-contract';
import {
  createSyncHttpClient,
  SyncApiAuthError,
} from '@pkgs/sync-engine-client-ts/sync-http-client';

afterEach(() => metrics.disable());

type RecordedTarget = {
  readonly target: string;
  readonly outcome: string;
};

function recordSyncTargets() {
  const recorded: RecordedTarget[] = [];
  const meter: Meter = {
    ...createNoopMeter(),
    createCounter: (name: string) => ({
      add: (_value: number, attributes?: MetricAttributes) => {
        if (name !== 'sync.work.target') return;
        recorded.push({
          target: String(attributes?.['app.sync.target']),
          outcome: String(attributes?.['app.outcome']),
        });
      },
    }),
    createHistogram: () => ({ record: () => {} }),
  };
  metrics.setGlobalMeterProvider({ getMeter: () => meter });
  return recorded;
}

test('401 retry measures the retried load without charging token renewal time', async () => {
  const recorded = recordSyncTargets();
  const { clock, timers } = createHarnessClock({ startMs: 1_000 });
  const stop = installSyncPerformance(clock.now, { timers });
  let attempts = 0;
  const client = createSyncHttpClient({
    getBaseUrl: () => 'https://sync.test',
    fetchFn: () =>
      new Promise((resolve) => {
        attempts += 1;
        if (attempts === 1) {
          clock.advance(80);
          resolve(
            Response.json({ error: 'auth', reason: 'expired' }, { status: 401 })
          );
          return;
        }
        clock.advance(100);
        resolve(Response.json({ responses: [{ status: 'not_modified' }] }));
      }),
    auth: {
      getAccountId: () => 'account-1',
      getDeviceId: () => 'device-1',
      getSessionToken: () => 'stale-token',
    },
    getFreshAuthToken: async () => {
      clock.advance(1_200);
      return 'fresh-token';
    },
    now: clock.now,
    timers,
  });
  try {
    await expect(
      client.postQueries([{ name: 'probe', params: {} }])
    ).resolves.toEqual([{ status: 'not_modified' }]);
    expect(recorded).toEqual([
      { target: 'read-fast', outcome: 'good' },
      { target: 'read-tail', outcome: 'good' },
      { target: 'read-deadline', outcome: 'good' },
    ]);
  } finally {
    stop();
  }
});

test('401 upgrade_required refusal settles immediately without leaking a deadline timer', async () => {
  const recorded = recordSyncTargets();
  const { clock, timers } = createHarnessClock({ startMs: 1_000 });
  const stop = installSyncPerformance(clock.now, { timers });
  const client = createSyncHttpClient({
    getBaseUrl: () => 'https://sync.test',
    fetchFn: () =>
      new Promise((resolve) => {
        resolve(
          Response.json(
            { error: 'auth', reason: 'upgrade_required' },
            { status: 401 }
          )
        );
      }),
    auth: {
      getAccountId: () => 'account-1',
      getDeviceId: () => 'device-1',
      getSessionToken: () => 'stale-token',
    },
    getFreshAuthToken: () => Promise.resolve('fresh-token'),
    now: clock.now,
    timers,
  });
  try {
    const error: unknown = await client
      .postQueries([{ name: 'probe', params: {} }])
      .catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(SyncApiAuthError);
    expect(error).toMatchObject({ reason: 'upgrade_required' });
    expect(recorded).toEqual([
      { target: 'read-fast', outcome: 'bad' },
      { target: 'read-tail', outcome: 'bad' },
      { target: 'read-deadline', outcome: 'bad' },
    ]);
    clock.advance(5_000);
    expect(recorded).toHaveLength(3);
  } finally {
    stop();
  }
});
