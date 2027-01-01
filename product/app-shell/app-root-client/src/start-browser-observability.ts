import {
  setDeferredDownloadObserver,
  setDeferredMountYield,
} from '@platform/async-client/deferred-component';
import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import { LAYOUT_STABILITY_GLOBAL } from '@platform/layout-stability-shared/layout-stability';
import { installLayoutStabilityMonitor } from '@platform/layout-stability-shared/layout-stability-monitor';
import { createBrowserTelemetry } from '@platform/observability-client/browser';
import {
  browserPaintSchedulers,
  browserSyncCohort,
  installDeviceExperience,
  noteLayoutShift,
  personDeviceOs,
} from '@platform/observability-client/experience-device';
import { createHttpSpanExporter } from '@platform/observability-client/http-span-exporter';
import { reportLayoutStability } from '@platform/observability-client/layout-stability-telemetry';
import {
  installMainThreadStallWatch,
  webLongTasks,
} from '@platform/observability-client/main-thread-stall';
import { AcknowledgedLogExporter } from '@platform/observability-runtime-shared/acknowledged-log-exporter';
import { acknowledgedMetricExporter } from '@platform/observability-runtime-shared/acknowledged-metric-exporter';
import { TelemetryOutbox } from '@platform/observability-runtime-shared/telemetry-outbox';
import { UNSTATED_ENVIRONMENT } from '@platform/observability-shared/deployment-environment';
import {
  type ExperienceOsFamily,
  recordExperience,
} from '@platform/observability-shared/experience-metrics';
import {
  parseTelemetryShare,
  TELEMETRY_SHARE_HEADER,
} from '@platform/observability-shared/telemetry-share';
import { browserTelemetryPreparation } from '@platform/observability-transport-client/telemetry-preparation';
import { createTelemetryShareGate } from '@platform/observability-transport-client/telemetry-share-gate';
import {
  ALWAYS_SAMPLED_BROWSER_ROOTS,
  installBrowserObservabilityBoundaries,
  setBrowserTraceFlush,
} from '@product/app-env-client/browser-boundaries';
import { browserObservabilityIdentity } from '@product/app-env-client/browser-identity';
import { hasEarlyCrash } from '@product/app-env-client/early-crash-capture';
import { APP_VERSION } from '@product/app-root-shared/app-metadata';
import { notifyAuthHttpStatus } from '@product/auth-client/session-invalidation';
import { serviceName } from '@product/product-identity-shared/technical-names';
import type { BrowserObservabilityArgs } from './browser-observability-args';
import { BROWSER_TRACE_SAMPLE_RATIO } from './browser-trace-sample-ratio';
import { createOfflineHttp } from './offline-network-http';
import { createSerializedPaintYield } from './turn-gap';
import { installBrowserPerformanceTelemetry } from './wall';

const startedOn = new WeakSet<Window>();

function attachRuntimeListeners(args: {
  readonly obs: BrowserObservabilityArgs;
  readonly runtime: ReturnType<typeof openTelemetry>;
  readonly outbox: TelemetryOutbox;
}): void {
  setDeferredDownloadObserver((succeeded) =>
    recordExperience('screen-download', succeeded)
  );
  setDeferredMountYield(
    createSerializedPaintYield(args.obs.env.timers, args.obs.env.frame)
  );
  const removePerformance = installBrowserPerformanceTelemetry(
    args.obs.env.clock.now,
    noteLayoutShift
  );
  reportLayoutStability({
    monitor: installLayoutStabilityMonitor(window, LAYOUT_STABILITY_GLOBAL),
    now: args.obs.env.clock.now,
    createId: args.obs.env.createId,
  });
  setBrowserTraceFlush(() =>
    args.runtime.forceFlush().then(() => args.outbox.flush())
  );
  const removeBoundaries = installBrowserObservabilityBoundaries({
    timeOriginMs: args.obs.timeOriginMs,
  });
  const page = webPageLifecycle();
  const removeStallWatch = installMainThreadStallWatch({
    now: args.obs.env.clock.now,
    timers: args.obs.env.timers,
    page,
    longTasks: webLongTasks(args.obs.timeOriginMs),
  });
  page.onLeave(() => {
    setDeferredDownloadObserver(undefined);
    setDeferredMountYield(undefined);
    removePerformance();
    removeBoundaries();
    removeStallWatch();
    void args.runtime
      .forceFlush()
      .then(() => args.outbox.flush())
      .catch(() => undefined);
  });
}

const TELEMETRY_MUX_MAX_BYTES = 3_500;
// A queued mux frame can be shed without acknowledgement. Keep traces in
// the durable outbox until the HTTP ingestion endpoint accepts them.
const TELEMETRY_PATH_RE = /\/api\/observability\/v1\/(logs|metrics)$/;

function readTelemetryBodyText(body: RequestInit['body']): string | null {
  if (typeof body === 'string') return body;
  if (body instanceof Uint8Array || body instanceof ArrayBuffer) {
    return new TextDecoder().decode(body);
  }
  return null;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decodeTelemetryPayload(
  body: RequestInit['body']
): Record<string, unknown> | null {
  const raw = readTelemetryBodyText(body);
  if (raw === null || raw.length === 0 || raw.length > TELEMETRY_MUX_MAX_BYTES)
    return null;
  if (new TextEncoder().encode(raw).byteLength > TELEMETRY_MUX_MAX_BYTES)
    return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isPlainRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function telemetryRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.toString() : input.url;
}

function createMuxTelemetryFetch(
  args: BrowserObservabilityArgs
): typeof args.env.server {
  const httpFetch = createOfflineHttp(args.offline, args.env.server);
  return (input, init) => {
    const mux = args.env.directMessages.mux;
    const isPost = (init?.method ?? 'GET').toUpperCase() === 'POST';
    const signal =
      mux?.isEnabled() === true && isPost
        ? TELEMETRY_PATH_RE.exec(telemetryRequestUrl(input))?.[1]
        : undefined;
    const body =
      signal === undefined ? null : decodeTelemetryPayload(init?.body);
    if (
      mux !== undefined &&
      signal !== undefined &&
      body !== null &&
      mux.sendObs({ op: 'obs.tel', sample: { signal, body } })
    ) {
      return Promise.resolve(new Response(null, { status: 200 }));
    }
    return httpFetch(input, init);
  };
}

function bindMuxRevocation(args: BrowserObservabilityArgs): void {
  let bound: BrowserObservabilityArgs['env']['directMessages']['mux'];
  let stop: (() => void) | undefined;
  const attach = (
    mux: NonNullable<BrowserObservabilityArgs['env']['directMessages']['mux']>
  ): void => {
    if (mux === bound) return;
    stop?.();
    bound = mux;
    stop = mux.onAuthRevoked(() => {
      const accountId = browserObservabilityIdentity().userId;
      notifyAuthHttpStatus(
        401,
        accountId !== undefined && accountId.length > 0 ? accountId : undefined
      );
    });
  };
  if (args.env.directMessages.mux !== undefined) {
    attach(args.env.directMessages.mux);
  }
  args.env.directMessages.onMux = attach;
}

export function startBrowserObservability(
  args: BrowserObservabilityArgs,
  buildSha: string
): void {
  if (startedOn.has(window)) return;
  startedOn.add(window);
  bindMuxRevocation(args);
  const telemetryFetch = createMuxTelemetryFetch(args);
  const outbox = new TelemetryOutbox({
    store: args.env.objectStore.withPrefix('observability/outbox/'),
    http: { fetch: telemetryFetch },
    clock: args.env.clock,
    timers: args.env.timers,
    createId: args.env.createId,
    endpoints: {
      traces: signalUrl(args.env.serverUrl, 'traces'),
      logs: signalUrl(args.env.serverUrl, 'logs'),
    },
  });
  const deviceOs = personDeviceOs(window);
  const runtime = openTelemetry({
    args,
    buildSha,
    outbox,
    deviceOs,
    telemetryFetch,
  });
  outbox.start();
  if (deviceOs !== undefined)
    installDeviceExperience({
      window,
      now: args.monotonicNow,
      timers: args.env.timers,
      paint: browserPaintSchedulers(window),
      send: () => void runtime.forceFlush().catch(() => undefined),
      initialFailed: hasEarlyCrash(),
      foreground: {
        isForeground: args.env.lifecycle.isForeground,
        onBackground: (run) =>
          args.env.lifecycle.subscribe((event) => {
            if (event === 'background') run();
          }),
      },
      beforePostPaint: args.env.frame.onBeforePostPaint,
    });
  attachRuntimeListeners({ obs: args, runtime, outbox });
}

function openTelemetry(input: {
  readonly args: BrowserObservabilityArgs;
  readonly buildSha: string;
  readonly outbox: TelemetryOutbox;
  readonly deviceOs: ExperienceOsFamily | undefined;
  readonly telemetryFetch: BrowserObservabilityArgs['env']['server'];
}) {
  const { args, buildSha, outbox, deviceOs, telemetryFetch } = input;
  const http = outbox.http;
  const tracesUrl = signalUrl(args.env.serverUrl, 'traces');
  const page = webPageLifecycle();
  const prepare = browserTelemetryPreparation(page, args.env.timers);
  const share = createTelemetryShareGate({
    header: TELEMETRY_SHARE_HEADER,
    parse: parseTelemetryShare,
    store: args.env.objectStore.withPrefix('observability/share/'),
    now: args.env.clock.now,
    roll: args.env.random(),
  });
  return createBrowserTelemetry({
    instanceId: args.env.createId(),
    monotonicNow: args.monotonicNow,
    performanceTimers: args.env.timers,
    ...(deviceOs === undefined ? {} : { deviceOs }),
    syncCohort: () => browserSyncCohort(window, page),
    metricExporter: share.metrics(
      acknowledgedMetricExporter(
        signalUrl(args.env.serverUrl, 'metrics'),
        share.http({
          fetch: telemetryFetch,
          prepare: prepare.metrics,
        }),
        args.env.timers
      )
    ),
    serviceName: serviceName('client'),
    serviceVersion: APP_VERSION,
    environment: UNSTATED_ENVIRONMENT,
    buildSha,
    traceSampleRatio: BROWSER_TRACE_SAMPLE_RATIO,
    alwaysSampledRoots: ALWAYS_SAMPLED_BROWSER_ROOTS,
    identity: browserObservabilityIdentity,
    page,
    exporter: createHttpSpanExporter({
      url: tracesUrl,
      http: { ...http, prepare: prepare.traces },
    }),
    otlpUrl: tracesUrl,
    logExporter: share.logs(
      new AcknowledgedLogExporter(
        signalUrl(args.env.serverUrl, 'logs'),
        {},
        { ...http, prepare: prepare.logs },
        args.env.timers
      )
    ),
  });
}

function signalUrl(
  serverUrl: string,
  signal: 'traces' | 'logs' | 'metrics'
): string {
  return new URL(`/api/observability/v1/${signal}`, serverUrl).toString();
}
