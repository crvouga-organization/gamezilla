// @io-wall-ok random network

import { BUG_REPORTER_TRUST_PATH } from '@libs/app-root-server-ts/bug-reporter-trust-path';
import { createApiObjectStore } from '@libs/app-root-server-ts/object-store';
import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import { workerEnvToSecretRecord } from '@libs/app-root-shared-ts/env';
import { createApiSecretStore } from '@libs/app-root-shared-ts/secret-store';
import type { ExecutionContext } from '@libs/app-root-shared-ts/worker-handler';
import { bugReportDailyLimitForTrust } from '@libs/permissions-server-ts/bug-reporter-trust';
import {
  monotonicClock,
  wallClock,
  wallTimers,
} from '@pkgs/clock-shared-ts/wall';
import {
  BUG_REPORT_PATH,
  createBugReportHttpApp,
} from '@pkgs/feedback-server-ts/bug-report-http-app';
import {
  GitHubBugReportRecords,
  type GitHubBugReportRecordsOptions,
} from '@pkgs/feedback-server-ts/github-bug-report-records';
import { objectStoreBugReportAttachments } from '@pkgs/feedback-server-ts/object-store-bug-reports';
import {
  type DailyBugReportLimit,
  readBugReporterTrust,
} from '@pkgs/feedback-shared-ts/bug-report';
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

async function askDailyLimit(
  request: Request,
  env: ApiWorkerEnv,
  ctx: ExecutionContext
): Promise<DailyBugReportLimit> {
  const authorization = request.headers.get('Authorization');
  const deviceId = request.headers.get(ANON_ID_HEADER);
  if (!authorization?.startsWith('Bearer ') || !deviceId)
    return bugReportDailyLimitForTrust('guest');
  const product = await import('./product-server');
  const response = await product.default.fetch(
    new Request(new URL(BUG_REPORTER_TRUST_PATH, request.url), {
      headers: { Authorization: authorization, [ANON_ID_HEADER]: deviceId },
    }),
    env,
    ctx
  );
  if (!response.ok) {
    await response.body?.cancel();
    return 'unknown';
  }
  const trust = readBugReporterTrust(await response.json());
  return trust === null ? 'unknown' : bugReportDailyLimitForTrust(trust);
}

function dailyLimitFor(env: ApiWorkerEnv, ctx: ExecutionContext) {
  return (request: Request): Promise<DailyBugReportLimit> =>
    new Promise((resolve, reject) => {
      const handle = wallTimers.setTimeout(
        () => resolve('unknown'),
        DAILY_LIMIT_TIMEOUT_MS
      );
      askDailyLimit(request, env, ctx)
        .then(resolve, reject)
        .finally(() => wallTimers.clearTimeout(handle));
    });
}

export async function handleRootBugReport(
  request: Request,
  env: ApiWorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  const http = createTimeoutHttp();
  try {
    const store = await openBugReportStore(env, http);
    const origin = new URL(request.url).origin;
    const github = createGitHubRecords(env, origin, http);
    const response = createBugReportHttpApp({
      requestScope: env,
      store: {
        records: {
          readForSubmission: () => github.readForSubmission(),
          find: (id) => github.find(id),
          countOnDay: (day, reporterId) => github.countOnDay(day, reporterId),
          record: (report) => github.record(report),
          check: () => throttledDestinationCheck(() => github.check()),
        },
        attachments: objectStoreBugReportAttachments(store),
      },
      clock: wallClock,
      allowedOrigins: bugReportOrigins(env, origin),
      dailyLimitFor: dailyLimitFor(env, ctx),
      onFailure: (error) => console.error('bug report not received', error),
    })(request);
    if (request.method === 'POST')
      ctx.waitUntil(
        response.then(
          () => undefined,
          () => undefined
        )
      );
    return await response;
  } catch (error) {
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
      import('@pkgs/feedback-server-ts/send-metrics'),
      import('@pkgs/http-client-shared-ts/global'),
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
