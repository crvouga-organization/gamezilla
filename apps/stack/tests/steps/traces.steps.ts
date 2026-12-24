// @io-wall-ok clock timers random

import { expect } from 'bun:test';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { ENV_FILES } from '@product/infra-shared/envs';
import { workerName } from '@product/infra-shared/wrangler';
import {
  appTraceIsReadable,
  requestAppTrace,
} from '@product/infra-observability-server/app-trace-probe';
import {
  backgroundWork,
  newestTrailAgeMs,
  signedInRequests,
  trailEnvironmentSources,
  trailEnvironments,
  unknownEnvironments,
} from '@product/infra-observability-server/trail-probes';
import { wallClock } from '@platform/clock-shared/wall';
import { createArchiveMetricSource } from '@platform/observability-archive-shared/metric-archive';
import { windowEnding } from '@platform/observability-archive-shared/metric-selector';
import { ArchiveTraceStore } from '@platform/observability-cli-shared/archive-traces';
import { readCloudflareErrors } from '@platform/observability-cli-shared/cloudflare-errors';
import { EXPERIENCE_TARGET_METRIC } from '@platform/observability-shared/experience-metrics';
import { OUTBOX_DRAIN_RUNS_METRIC } from '@platform/observability-shared/outbox-metrics';
import { createPgPool } from '@platform/sql-client-postgres-server/connect';
import sql from '@platform/sql-shared/sql';
import { eventually, Then } from './define';
import { type LiveWorld, requireSecret } from './live-world';
import { postSyncQueries, signInMonitorSession } from './monitor-session';
import { attributionOfOwnRequest } from './request-attribution';
import { traceArchive } from './trace-archive';
import { wallWait } from './wall-wait';

const TOKEN_WARMUP_MS = 3 * 60 * 1000;
const RETRY_MS = 10_000;
const TRAIL_STALE_MS = 5 * 60 * 1000;
const RECENT_MS = 5 * 60 * 1000;

function archive(w: LiveWorld) {
  return traceArchive(w.http, w.env.env);
}

async function expectRecordedRequest(w: LiveWorld) {
  const probe = {
    traceId: crypto.randomUUID().replaceAll('-', ''),
    spanId: crypto.randomUUID().replaceAll('-', '').slice(0, 16),
  };
  expect(
    await requestAppTrace(w.http, w.origins.api, probe),
    'the app could not answer the trace probe'
  ).toBe(true);
  const readable = await eventually(
    () =>
      appTraceIsReadable({
        probe,
        archive: archive(w),
        nowMs: wallClock.now(),
      }),
    { maxWaitMs: TOKEN_WARMUP_MS, retryMs: RETRY_MS, ...wallWait }
  );
  expect(
    readable,
    'the real app handled the request but its trace never reached the telemetry archive'
  ).toBe(true);
}

Then(
  'after the app answers a new request the team can find that same request in the trail',
  async (w) => {
    await expectRecordedRequest(w);
  }
);

Then(
  'the team can read recent errors and follow a new request by its record number',
  async (w) => {
    const nowMs = wallClock.now();
    const traces = new ArchiveTraceStore({
      ...archive(w),
      now: () => nowMs,
    });
    const errors = await traces.recent(
      { startMs: nowMs - RECENT_MS, endMs: nowMs },
      { errorsOnly: true }
    );
    expect(
      errors.every((ref) => ref.errorCount > 0),
      'recent errors read from the archive include traces without an error'
    ).toBe(true);
    const platform = await readCloudflareErrors({
      http: w.http,
      accountId: requireSecret('CLOUDFLARE_ACCOUNT_ID'),
      token: requireSecret('CLOUDFLARE_API_TOKEN'),
      service: workerName(w.deployed()),
      range: { startMs: nowMs - 60_000, endMs: nowMs },
      signal: AbortSignal.timeout(15_000),
    });
    expect(
      Number.isFinite(platform.count),
      'retained platform errors are inaccessible'
    ).toBe(true);
    await expectRecordedRequest(w);
  }
);

Then(
  'the team can find an app record from this environment from the last five minutes',
  async (w) => {
    let ageMs: number | null = null;
    const fresh = await eventually(
      async () => {
        ageMs = await newestTrailAgeMs(archive(w), {
          nowMs: wallClock.now(),
          lookbackMs: TRAIL_STALE_MS,
        });
        return ageMs !== null && ageMs >= 0 && ageMs <= TRAIL_STALE_MS;
      },
      { maxWaitMs: TOKEN_WARMUP_MS, retryMs: RETRY_MS, ...wallWait }
    );
    expect(
      fresh,
      `nothing was written to the trail for ${w.env.env} in the last ${String(TRAIL_STALE_MS / 60_000)} minutes`
    ).toBe(true);
  }
);

Then(
  'every record in the trail comes from an environment of the app',
  async (w) => {
    const deployed = Object.values(ENV_FILES).map((file) => file.env);
    const found = await trailEnvironments(archive(w), {
      nowMs: wallClock.now(),
      lookbackMs: RECENT_MS,
    });
    expect(found).toContain(w.env.env);
    const unknown = unknownEnvironments(found, deployed);
    const sources = await Promise.all(
      unknown.map(async (environment) => ({
        environment,
        traces: await trailEnvironmentSources(archive(w), {
          claimed: environment,
          nowMs: wallClock.now(),
          lookbackMs: RECENT_MS,
        }),
      }))
    );
    expect(
      unknown,
      `records name an environment no deployment owns: ${JSON.stringify(sources)}`
    ).toEqual([]);
  }
);

Then(
  'at least one request needing an account was answered and every such answer names its account',
  async (w) => {
    const session = await signInMonitorSession(w);
    const seen = await attributionOfOwnRequest(
      {
        ask: () => postSyncQueries(w, session, [{ name: 'ownProfile' }]),
        read: () =>
          signedInRequests(archive(w), {
            nowMs: wallClock.now(),
            lookbackMs: RECENT_MS,
          }),
      },
      { maxWaitMs: TOKEN_WARMUP_MS, retryMs: RETRY_MS, ...wallWait }
    );
    expect(
      seen.answered,
      'No answered account requests to check for attribution'
    ).toBeGreaterThan(0);
    expect(
      seen.nameless,
      `${String(seen.nameless)} of ${String(seen.answered)} recent requests that need an account do not say whose they were`
    ).toBe(0);
  }
);

const WORK_WINDOW_MS = 3 * 60 * 1000;
const WORK_FAILURE_LIMIT = 0.25;

Then(
  'scheduled deliveries ran in the last three minutes and no more than one in four runs failed',
  async (w) => {
    let seen = { runs: 0, failed: 0 };
    const succeeded = await eventually(
      async () => {
        seen = await backgroundWork(archive(w), {
          nowMs: wallClock.now(),
          lookbackMs: WORK_WINDOW_MS,
        });
        return seen.runs > 0 && seen.failed / seen.runs <= WORK_FAILURE_LIMIT;
      },
      {
        maxWaitMs: TOKEN_WARMUP_MS + WORK_WINDOW_MS,
        retryMs: RETRY_MS,
        ...wallWait,
      }
    );
    expect(
      succeeded,
      `${String(seen.failed)} of ${String(seen.runs)} scheduled outbox drains in the last ${String(WORK_WINDOW_MS / 60_000)} minutes failed`
    ).toBe(true);
  }
);

const REPORT_WINDOW_MS = 24 * 60 * 60 * 1000;

async function heard(w: LiveWorld, metric: string): Promise<number> {
  const nowMs = wallClock.now();
  const points = await createArchiveMetricSource({
    ...archive(w),
    now: () => nowMs,
    compact: false,
  }).points(windowEnding(nowMs, REPORT_WINDOW_MS), [metric]);
  return points.length;
}

Then(
  "the team has heard within the last day how the app felt on people's devices",
  async (w) => {
    expect(
      await heard(w, EXPERIENCE_TARGET_METRIC.name),
      'no device report reached the telemetry archive in the last day'
    ).toBeGreaterThan(0);
  }
);

Then(
  'the team has heard within the last day what the app did for people in the background',
  async (w) => {
    expect(
      await heard(w, OUTBOX_DRAIN_RUNS_METRIC.name),
      'no background report reached the telemetry archive in the last day'
    ).toBeGreaterThan(0);
  }
);

Then(
  'at least one scheduled delivery finishes and all deliveries already due finish before the check ends',
  async () => {
    const { pool, sqlClient } = createPgPool({
      connectionString: requireSecret('DATABASE_URL'),
      dbScope: appPostgresDbScope(),
      max: 1,
    });
    try {
      const start = wallClock.now();
      const since = new Date(start - WORK_WINDOW_MS).toISOString();
      const due = new Date(start).toISOString();
      let finished = 0;
      let pending = 0;
      const drained = await eventually(
        async () => {
          const rows = await sqlClient.query(sql<{
            finished: string | number;
            pending: string | number;
          }>`
            SELECT count(CASE WHEN d.processed_at >= ${since}
                       AND d.processed_at <= ${new Date(wallClock.now()).toISOString()}
                       AND d.last_error IS NULL
                   THEN 1 END) AS finished,
                   count(CASE WHEN d.processed_at IS NULL OR d.last_error IS NOT NULL
                   THEN 1 END) AS pending
              FROM outbox_deliveries d JOIN outbox_events e ON e.id = d.event_id
             WHERE d.deleted_at IS NULL AND e.deleted_at IS NULL
               AND COALESCE(e.available_at, e.created_at) <= ${due}
               AND (d.processed_at IS NULL OR d.processed_at >= ${since})
          `);
          finished = Number(rows[0]?.finished);
          pending = Number(rows[0]?.pending);
          return finished > 0 && pending === 0;
        },
        { maxWaitMs: WORK_WINDOW_MS, retryMs: RETRY_MS, ...wallWait }
      );
      expect(
        drained,
        `Deliveries due by ${due}: ${finished} recently completed, ${pending} still waiting or failed`
      ).toBe(true);
    } finally {
      await pool.end();
    }
  }
);
