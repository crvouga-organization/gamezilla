// @io-wall-ok random network

import { monotonicClock, wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { BUG_REPORTER_TRUST_PATH } from '@product/app-root-server/bug-reporter-trust-path';
import { createApiObjectStore } from '@product/app-root-server/object-store';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import { workerEnvToSecretRecord } from '@product/app-root-shared/env';
import { createApiSecretStore } from '@product/app-root-shared/secret-store';
import type { ExecutionContext } from '@product/app-root-shared/worker-handler';
import {
  BUG_REPORT_PATH,
  createBugReportHttpApp,
} from '@product/feedback-server/bug-report-http-app';
import { createCachedDailyLimit } from '@product/feedback-server/cached-daily-limit';
import {
  GitHubBugReportRecords,
  type GitHubBugReportRecordsOptions,
} from '@product/feedback-server/github-bug-report-records';
import { createIndexedBugReportRecords } from '@product/feedback-server/indexed-bug-report-records';
import { objectStoreBugReportAttachments } from '@product/feedback-server/object-store-bug-reports';
import {
  type DailyBugReportLimit,
  readBugReporterTrust,
} from '@product/feedback-shared/bug-report';
import type { BugReportRecords } from '@product/feedback-shared/types';
import { bugReportDailyLimitForTrust } from '@product/permissions-server/bug-reporter-trust';
import { bugReportLabels } from './bug-report-labels';
import { bugReportOrigins } from './bug-report-origins';
import { createOnceCell } from './once-cell';
import {
  corsAllowedOriginsForEnv,
  corsHeadersForRequest,
  hidesErrorDetail,
} from './worker-route-responses';

class NotConfigured extends Error {}

const CHECK_EVERY_MS = 5 * 60_000;
const BUG_REPORT_HTTP_TIMEOUT_MS = 25_000;
const DAILY_LIMIT_TIMEOUT_MS = 8_000;
const ANON_ID_HEADER = 'x-anon-id';

type Notes = NonNullable<GitHubBugReportRecordsOptions['notes']>;
type SendRecorder = (sent: {
  readonly status: number;
  readonly durationMs: number;
}) => void;

const SESSION = /^[a-zA-Z0-9_-]{8,64}$/;

function createThrottle(everyMs: number) {
  let lastRunAt = 0;
  return async (run: () => Promise<unknown>): Promise<void> => {
    if (wallClock.now() - lastRunAt < everyMs) return;
    await run();
    lastRunAt = wallClock.now();
  };
}

const throttledDestinationCheck = createThrottle(CHECK_EVERY_MS);
const sendRecorder = createOnceCell<SendRecorder>();

function sessionIdField(value: unknown): unknown {
  return typeof value === 'object' && value !== null && 'sessionId' in value
    ? value.sessionId
    : undefined;
}

function sessionIdOf(report: Parameters<Notes>[0]): unknown {
  const session = report.debugInfo.details.find(
    (detail) => detail.name === 'session'
  );
  return session?.status === 'available'
    ? sessionIdField(session.value)
    : undefined;
}

const agentNotes: Notes = (report) => {
  const sessionId = sessionIdOf(report);
  return [
    ...(typeof sessionId === 'string' && SESSION.test(sessionId)
      ? [
          `Telemetry of the same visit: \`bun obs find ${sessionId} --source prod\`.`,
        ]
      : []),
    "To fix it, run `/feedback-implement` with this issue's number.",
  ];
};

function createTimeoutHttp() {
  return {
    async fetch(input: RequestInfo | URL, init?: RequestInit) {
      const controller = new AbortController();
      const handle = wallTimers.setTimeout(
        () => controller.abort(),
        BUG_REPORT_HTTP_TIMEOUT_MS
      );
      const abort = () => controller.abort();
      init?.signal?.addEventListener('abort', abort, { once: true });
      try {
        return await globalThis.fetch(input, {
          ...init,
          signal: controller.signal,
        });
      } finally {
        wallTimers.clearTimeout(handle);
        init?.signal?.removeEventListener('abort', abort);
      }
    },
  };
}

async function openBugReportStore(
  env: ApiWorkerEnv,
  http: ReturnType<typeof createTimeoutHttp>
) {
  const secretStore = createApiSecretStore(
    workerEnvToSecretRecord(env),
    wallClock.now
  );
  return (
    await createApiObjectStore(secretStore, {
      now: wallClock.now,
      http,
      requireCredentials: true,
    })
  ).withPrefix('bug-reports');
}

function createGitHubRecords(
  env: ApiWorkerEnv,
  origin: string,
  http: ReturnType<typeof createTimeoutHttp>
): GitHubBugReportRecords {
  const token = env.FEEDBACK_GITHUB_TOKEN?.trim();
  const repository = env.FEEDBACK_GITHUB_REPOSITORY?.trim();
  const apiOrigin = env.FEEDBACK_GITHUB_API_ORIGIN?.trim();
  if (!token || !repository) throw new NotConfigured();
  return new GitHubBugReportRecords({
    token,
    repository,
    environment: env.DEPLOYMENT_ENVIRONMENT?.trim() || 'local',
    http,
    ...(apiOrigin ? { apiOrigin } : {}),
    reportBaseUrl: `${origin}${BUG_REPORT_PATH}/reports`,
    notes: agentNotes,
    labels: bugReportLabels,
    historyScope: env,
  });
}

function bugReportUnavailable(
  error: unknown,
  request: Request,
  env: ApiWorkerEnv
): Response {
  const reason =
    error instanceof NotConfigured
      ? 'FEEDBACK_GITHUB_TOKEN or FEEDBACK_GITHUB_REPOSITORY is not set'
      : 'storage is unavailable';
  console.error('bug reports cannot be received', reason, error);
  const body = hidesErrorDetail(env)
    ? { error: 'Bug reports cannot be received right now' }
    : { error: 'Bug reports cannot be received right now', reason };
  return Response.json(body, {
    status: 503,
    headers: {
      'Cache-Control': 'no-store',
      ...corsHeadersForRequest(request, corsAllowedOriginsForEnv(env, request)),
    },
  });
}

async function lookupDailyLimit(args: {
  readonly requestUrl: string;
  readonly authorization: string;
  readonly deviceId: string;
  readonly env: ApiWorkerEnv;
  readonly ctx: ExecutionContext;
}): Promise<DailyBugReportLimit> {
  const product = await import('./product-server');
  const response = await product.default.fetch(
    new Request(new URL(BUG_REPORTER_TRUST_PATH, args.requestUrl), {
      headers: {
        Authorization: args.authorization,
        [ANON_ID_HEADER]: args.deviceId,
      },
    }),
    args.env,
    args.ctx
  );
  if (!response.ok) {
    await response.body?.cancel();
    return 'unknown';
  }
  const trust = readBugReporterTrust(await response.json());
  return trust === null ? 'unknown' : bugReportDailyLimitForTrust(trust);
}

function dailyLimitFor(
  requestUrl: string,
  env: ApiWorkerEnv,
  ctx: ExecutionContext
) {
  return createCachedDailyLimit({
    scope: env,
    now: wallClock.now,
    timers: wallTimers,
    timeoutMs: DAILY_LIMIT_TIMEOUT_MS,
    guestLimit: bugReportDailyLimitForTrust('guest'),
    waitUntil: ctx.waitUntil.bind(ctx),
    lookup: (authorization, deviceId) =>
      lookupDailyLimit({ requestUrl, authorization, deviceId, env, ctx }),
  });
}

async function openBugReportDb(env: ApiWorkerEnv): Promise<SqlClient | null> {
  const { readOptionalDatabaseUrlOverride } = await import(
    '@product/app-root-shared/env'
  );
  const url = readOptionalDatabaseUrlOverride(env);
  if (url === null) return null;
  const [{ openRequestDb }, { appPostgresDbScope }] = await Promise.all([
    import('@product/app-root-server/open-request-db-postgres'),
    import('@product/infra-storage-shared/scope'),
  ]);
  const opened = await openRequestDb(url, appPostgresDbScope(), {
    now: wallClock.now,
    connections: 1,
  });
  return opened.sqlClient;
}

async function openBugReportDeps(
  env: ApiWorkerEnv,
  http: ReturnType<typeof createTimeoutHttp>
): Promise<{ readonly store: ObjectStore; readonly db: SqlClient | null }> {
  const [storeResult, dbResult] = await Promise.allSettled([
    openBugReportStore(env, http),
    openBugReportDb(env),
  ]);
  if (storeResult.status === 'rejected') {
    if (dbResult.status === 'fulfilled' && dbResult.value !== null) {
      await dbResult.value.disconnect().catch(() => undefined);
    }
    throw storeResult.reason;
  }
  if (dbResult.status === 'rejected') {
    throw dbResult.reason;
  }
  return { store: storeResult.value, db: dbResult.value };
}

async function buildBugReportRecords(args: {
  readonly db: SqlClient | null;
  readonly github: GitHubBugReportRecords;
  readonly indexed: ReturnType<typeof createIndexedBugReportRecords>;
  readonly store: ObjectStore;
}): Promise<BugReportRecords> {
  const { db, github, indexed, store } = args;
  if (db === null) {
    return {
      readForSubmission: () => indexed.readForSubmission?.() ?? indexed,
      reserve: (id) => indexed.reserve(id),
      find: (id) => indexed.find(id),
      countOnDay: (day, reporterId) => indexed.countOnDay(day, reporterId),
      record: (report) => indexed.record(report),
      check: () => throttledDestinationCheck(() => github.check()),
    };
  }
  const { createPostgresBugReportRecords } = await import(
    '@product/feedback-server/postgres-bug-report-records'
  );
  const pg = createPostgresBugReportRecords({
    db,
    inner: github,
    fallback: indexed,
    mirrorStore: store,
    clock: wallClock,
    createId: () => crypto.randomUUID(),
    onMirrorError: (error) =>
      console.error('bug report index write failed', error),
  });
  return {
    readForSubmission: () => pg.readForSubmission?.() ?? pg,
    reserve: (id) => pg.reserve(id),
    find: (id) => pg.find(id),
    countOnDay: (day, reporterId) => pg.countOnDay(day, reporterId),
    record: (report) => pg.record(report),
    check: async () => {
      await Promise.all([
        throttledDestinationCheck(() => github.check()),
        pg.checkDb(),
      ]);
    },
  };
}

export async function handleRootBugReport(
  request: Request,
  env: ApiWorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  const http = createTimeoutHttp();
  let db: SqlClient | null = null;
  try {
    const deps = await openBugReportDeps(env, http);
    const { store } = deps;
    db = deps.db;
    const origin = new URL(request.url).origin;
    const github = createGitHubRecords(env, origin, http);
    const indexed = createIndexedBugReportRecords({
      inner: github,
      store,
      clock: wallClock,
      createId: () => crypto.randomUUID(),
      onIndexError: (error) =>
        console.error('bug report index write failed', error),
    });
    const records = await buildBugReportRecords({ db, github, indexed, store });
    const response = createBugReportHttpApp({
      requestScope: env,
      store: {
        records,
        attachments: objectStoreBugReportAttachments(store),
      },
      clock: wallClock,
      allowedOrigins: bugReportOrigins(env, origin),
      dailyLimitFor: dailyLimitFor(request.url, env, ctx),
      onFailure: (error) => console.error('bug report not received', error),
    })(request);
    const settled = response.finally(() => {
      void db?.disconnect().catch(() => undefined);
    });
    if (request.method === 'POST')
      ctx.waitUntil(
        settled.then(
          () => undefined,
          () => undefined
        )
      );
    return await settled;
  } catch (error) {
    await db?.disconnect().catch(() => undefined);
    return bugReportUnavailable(error, request, env);
  }
}

type TelemetryModule = typeof import('./worker-telemetry');

export async function countedBugReportSend(
  request: Request,
  env: ApiWorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  const started = monotonicClock.now();
  let telemetryModule: TelemetryModule | undefined;
  let telemetry:
    | { readonly flushWith: (w: (p: Promise<unknown>) => void) => void }
    | undefined;
  let metrics:
    | { readonly createBugReportSendMetrics: () => SendRecorder }
    | undefined;
  try {
    const [wt, sm, { createGlobalHttpClient }] = await Promise.all([
      import('./worker-telemetry'),
      import('@product/feedback-server/send-metrics'),
      import('@platform/http-client-shared/global'),
    ]);
    telemetryModule = wt;
    telemetry = wt.ensureWorkerTelemetry(
      env,
      () => crypto.randomUUID(),
      createGlobalHttpClient()
    );
    metrics = sm;
  } catch (error) {
    console.error('bug report telemetry unavailable', error);
  }
  const response =
    telemetryModule !== undefined
      ? await telemetryModule.traceBugReportRequest(request, () =>
          handleRootBugReport(request, env, ctx)
        )
      : await handleRootBugReport(request, env, ctx);
  const durationMs = monotonicClock.now() - started;
  try {
    if (metrics !== undefined) {
      const recordSend = sendRecorder.get(() =>
        metrics.createBugReportSendMetrics()
      );
      recordSend({ status: response.status, durationMs });
    }
    telemetry?.flushWith(ctx.waitUntil.bind(ctx));
  } catch (error) {
    console.error('bug report send not counted', error);
  }
  return response;
}
