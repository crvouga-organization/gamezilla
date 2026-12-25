import {
  installBrowserObservabilityBoundaries,
  setBrowserTraceFlush,
} from '@libs/app-env-client-ts/browser-boundaries';
import { browserObservabilityIdentity } from '@libs/app-env-client-ts/browser-identity';
import { hasEarlyCrash } from '@libs/app-env-client-ts/early-crash-capture';
import { APP_VERSION } from '@libs/app-root-shared-ts/app-metadata';
import { serviceName } from '@libs/product-identity-shared-ts/technical-names';
import {
  setDeferredDownloadObserver,
  setDeferredMountYield,
} from '@pkgs/async-root-client-ts/deferred-component';
import { webPageLifecycle } from '@pkgs/browser-client-ts/web-page-lifecycle';
import { LAYOUT_STABILITY_GLOBAL } from '@pkgs/layout-stability-shared-ts/layout-stability';
import { installLayoutStabilityMonitor } from '@pkgs/layout-stability-shared-ts/layout-stability-monitor';
import { createBrowserTelemetry } from '@pkgs/observability-root-client-ts/browser';
import {
  browserPaintSchedulers,
  browserSyncCohort,
  installDeviceExperience,
  noteLayoutShift,
  personDeviceOs,
} from '@pkgs/observability-root-client-ts/experience-device';
import { createHttpSpanExporter } from '@pkgs/observability-root-client-ts/http-span-exporter';
import { reportLayoutStability } from '@pkgs/observability-root-client-ts/layout-stability-telemetry';
import { installMainThreadStallWatch } from '@pkgs/observability-root-client-ts/main-thread-stall';
import { UNSTATED_ENVIRONMENT } from '@pkgs/observability-root-shared-ts/deployment-environment';
import {
  type ExperienceOsFamily,
  recordExperience,
} from '@pkgs/observability-root-shared-ts/experience-metrics';
import { AcknowledgedLogExporter } from '@pkgs/observability-runtime-shared-ts/acknowledged-log-exporter';
import { acknowledgedMetricExporter } from '@pkgs/observability-runtime-shared-ts/acknowledged-metric-exporter';
import { TelemetryOutbox } from '@pkgs/observability-runtime-shared-ts/telemetry-outbox';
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

export function startBrowserObservability(
  args: BrowserObservabilityArgs,
  buildSha: string
): void {
  if (startedOn.has(window)) return;
  startedOn.add(window);
  const outbox = new TelemetryOutbox({
    store: args.env.objectStore.withPrefix('observability/outbox/'),
    http: { fetch: createOfflineHttp(args.offline, args.env.server) },
    clock: args.env.clock,
    timers: args.env.timers,
    createId: args.env.createId,
    endpoints: {
      traces: signalUrl(args.env.serverUrl, 'traces'),
      logs: signalUrl(args.env.serverUrl, 'logs'),
    },
  });
  const deviceOs = personDeviceOs(window);
  const runtime = openTelemetry(args, buildSha, outbox, deviceOs);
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

function openTelemetry(
  args: BrowserObservabilityArgs,
  buildSha: string,
  outbox: TelemetryOutbox,
  deviceOs: ExperienceOsFamily | undefined
) {
  const http = outbox.http;
  const tracesUrl = signalUrl(args.env.serverUrl, 'traces');
  const page = webPageLifecycle();
  return createBrowserTelemetry({
    instanceId: args.env.createId(),
    monotonicNow: args.monotonicNow,
    performanceTimers: args.env.timers,
    ...(deviceOs === undefined ? {} : { deviceOs }),
    syncCohort: () => browserSyncCohort(window, page),
    metricExporter: acknowledgedMetricExporter(
      signalUrl(args.env.serverUrl, 'metrics'),
      { fetch: createOfflineHttp(args.offline, args.env.server) },
      args.env.timers
    ),
    serviceName: serviceName('client'),
    serviceVersion: APP_VERSION,
    environment: UNSTATED_ENVIRONMENT,
    buildSha,
    traceSampleRatio: BROWSER_TRACE_SAMPLE_RATIO,
    identity: browserObservabilityIdentity,
    page,
    exporter: createHttpSpanExporter({ url: tracesUrl, http }),
    otlpUrl: tracesUrl,
    logExporter: new AcknowledgedLogExporter(
      signalUrl(args.env.serverUrl, 'logs'),
      {},
      http,
      args.env.timers
    ),
  });
}

function signalUrl(
  serverUrl: string,
  signal: 'traces' | 'logs' | 'metrics'
): string {
  return new URL(`/api/observability/v1/${signal}`, serverUrl).toString();
}
