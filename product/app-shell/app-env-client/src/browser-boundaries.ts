import { context, SpanStatusCode, trace } from '@opentelemetry/api';
import { isResizeNotice } from '@platform/browser-client/resize-notice';
import { markAppUsable } from '@platform/observability-client/experience-launch';
import { createScreenTiming } from '@platform/observability-client/experience-rules';
import {
  installInteractionTiming,
  SLOW_INTERACTION_SPAN,
} from '@platform/observability-client/interaction-timing';
import { ATTR } from '@platform/observability-shared/attributes';
import { deserializeTraceContext } from '@platform/observability-shared/correlation';
import { addEvent, EVENT } from '@platform/observability-shared/events';
import { recordExperience } from '@platform/observability-shared/experience-metrics';
import { recordStructuredError } from '@platform/observability-shared/log';
import { SPAN } from '@platform/observability-shared/person-spans';
import {
  recordException,
  startSpan,
  withSpan,
} from '@platform/observability-shared/span';
import {
  clearPendingInteractionCorrelation,
  setInteractionRequestRunner,
  setPendingInteractionCorrelation,
} from '@platform/sync-engine-shared/interaction-correlation';
import {
  type BrowserStartupStage,
  recordRecentTraceId,
  trackBrowserStartup,
} from './browser-identity';
import { bufferEarlyCrash, drainEarlyCrashes } from './early-crash-capture';

type InteractionOutcome = 'navigation' | 'mutation' | 'request' | 'no_op';

type BoundaryState = {
  flushTraces: (() => Promise<void>) | undefined;
  startupDatabaseCounted: boolean;
};

const boundaryState: BoundaryState = {
  flushTraces: undefined,
  startupDatabaseCounted: false,
};

export function setBrowserTraceFlush(flush: () => Promise<void>): void {
  boundaryState.flushTraces = flush;
}

function asError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

export const ALWAYS_SAMPLED_BROWSER_ROOTS = [
  SLOW_INTERACTION_SPAN,
  SPAN.CLIENT_ERROR,
] as const;

function reportError(error: unknown, source: string): string | undefined {
  const exception = asError(error);
  const span = startSpan(
    SPAN.CLIENT_ERROR,
    {
      [ATTR.CODE_FILE_PATH]:
        'product/app-shell/app-env-client/src/browser-boundaries.ts',
      [ATTR.CODE_FUNCTION_NAME]: source,
    },
    { root: true }
  );
  const traceId = span.spanContext().traceId;
  if (/^0+$/.test(traceId)) {
    span.end();
    bufferEarlyCrash(exception, source);
    return undefined;
  }
  recordException(span, exception);
  recordStructuredError(
    exception,
    source,
    trace.setSpan(context.active(), span)
  );
  span.setStatus({ code: SpanStatusCode.ERROR, message: exception.message });
  recordRecentTraceId(traceId);
  span.setAttribute(ATTR.APP_ERROR_TRACE_ID, traceId);
  span.end();
  const pending = boundaryState.flushTraces?.();
  if (pending !== undefined)
    void pending.then(
      () => undefined,
      () => undefined
    );
  return traceId;
}

export const LOCAL_DATABASE = {
  worker: 'sqlite.opfs',
  memory: 'sqlite.memory',
} as const;

export function traceBrowserStartup<T>(
  name: BrowserStartupStage,
  work: () => Promise<T>
): Promise<T> {
  return trackBrowserStartup(name, () =>
    withSpan(
      name,
      work,
      name.startsWith('db.') ? { [ATTR.DB_SYSTEM_NAME]: 'sqlite' } : undefined
    )
  );
}

export function recordLocalDatabaseOpen(
  system: (typeof LOCAL_DATABASE)[keyof typeof LOCAL_DATABASE],
  failure?: unknown
): void {
  if (!boundaryState.startupDatabaseCounted) {
    boundaryState.startupDatabaseCounted = true;
    recordExperience('local-database', failure === undefined);
  }
  const span = startSpan('db.open', {
    [ATTR.DB_SYSTEM_NAME]: system,
    [ATTR.DB_OPERATION_NAME]: 'open',
    [ATTR.CODE_FILE_PATH]:
      'product/app-shell/app-env-client/src/open-main-sql-client.ts',
    [ATTR.CODE_FUNCTION_NAME]: 'openMainSqlClient',
  });
  if (failure !== undefined) {
    const cause = asError(failure);
    recordException(span, cause);
    span.setStatus({
      code: SpanStatusCode.ERROR,
      message: `durable local SQLite unavailable: ${cause.message}`,
    });
  }
  span.end();
}

export function reportAppUsable(): void {
  markAppUsable();
  if (typeof document !== 'undefined') {
    document.documentElement.dataset['appPrefetched'] ??= 'pending';
    if (typeof CustomEvent === 'function') {
      document.dispatchEvent(new CustomEvent('feedback:app-usable'));
    }
  }
}

export function reportAppPrefetched(): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset['appPrefetched'] = '1';
  }
}

export function createScreenExperience(now: () => number) {
  const screens = createScreenTiming(now);
  return {
    leaving: (): void => screens.leaving(),
    hidden: (): void => screens.hidden(),
    shown: (path: string): void => {
      const shown = screens.arrived(path);
      if (shown !== null) recordExperience(shown.stage, shown.ms);
    },
  };
}

export function reportSolidBoundaryError(error: unknown): string | undefined {
  return reportError(error, 'RootErrorBoundary');
}

function isMeaningfulTarget(target: EventTarget | null): target is Element {
  if (!(target instanceof Element)) return false;
  return (
    target.closest(
      'button,a,input,select,textarea,form,[role],[data-component],[data-screen]'
    ) !== null
  );
}

function stableTarget(target: Element): string {
  const element = target.closest(
    '[data-screen],[data-component],[role],button,a,input,select,textarea,form'
  );
  if (element === null) return target.tagName.toLowerCase();
  const screen = element.getAttribute('data-screen');
  if (screen !== null) return `screen:${screen}`;
  const component = element.getAttribute('data-component');
  if (component !== null) return `component:${component}`;
  const role = element.getAttribute('role');
  return role === null
    ? `element:${element.tagName.toLowerCase()}`
    : `role:${role}`;
}

function traceparentFor(
  span: ReturnType<typeof startSpan>
): string | undefined {
  const ctx = span.spanContext();
  if (!ctx.isRemote && /^0+$/.test(ctx.traceId)) return undefined;
  const flags = (ctx.traceFlags & 1).toString(16).padStart(2, '0');
  return `00-${ctx.traceId}-${ctx.spanId}-${flags}`;
}

function startInteraction(event: Event): void {
  if (!isMeaningfulTarget(event.target)) return;
  const before = `${location.pathname}${location.search}${location.hash}`;
  const isSubmit = event.type === 'submit';
  const span = startSpan(
    isSubmit ? 'interaction.submit' : 'interaction.click',
    {
      [ATTR.APP_INTERACTION_TYPE]: isSubmit ? 'submit' : 'click',
      [ATTR.APP_INTERACTION_TARGET]: stableTarget(event.target),
      [ATTR.CODE_FILE_PATH]:
        'product/app-shell/app-env-client/src/browser-boundaries.ts',
      [ATTR.CODE_FUNCTION_NAME]: 'startInteraction',
    }
  );
  recordRecentTraceId(span.spanContext().traceId);
  let outcome: InteractionOutcome = 'no_op';
  const traceparent = traceparentFor(span);
  if (traceparent !== undefined) {
    setPendingInteractionCorrelation({
      traceparent,
      markOutcome: (next) => {
        outcome = next;
      },
    });
  }
  addEvent(
    span,
    isSubmit ? EVENT.INTERACTION_SUBMITTED : EVENT.INTERACTION_CLICKED,
    {}
  );
  queueMicrotask(() => {
    const after = `${location.pathname}${location.search}${location.hash}`;
    if (after !== before) outcome = 'navigation';
    span.setAttribute(ATTR.APP_INTERACTION_OUTCOME, outcome);
    if (traceparent !== undefined) {
      clearPendingInteractionCorrelation(traceparent);
    }
    span.end();
  });
}

function recordRouteChange(): void {
  const span = startSpan('route.change', {
    [ATTR.APP_INTERACTION_TYPE]: 'route',
    [ATTR.APP_INTERACTION_TARGET]: 'window:history',
    [ATTR.APP_INTERACTION_OUTCOME]: 'navigation',
    [ATTR.CODE_FILE_PATH]:
      'product/app-shell/app-env-client/src/browser-boundaries.ts',
    [ATTR.CODE_FUNCTION_NAME]: 'recordRouteChange',
  });
  recordRecentTraceId(span.spanContext().traceId);
  addEvent(span, EVENT.ROUTE_CHANGED, {});
  span.end();
}

function interactionTargetName(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  return stableTarget(target);
}

export function installBrowserObservabilityBoundaries(args: {
  readonly timeOriginMs: number;
}): () => void {
  for (const entry of drainEarlyCrashes()) {
    reportError(entry.error, entry.source);
  }
  const onError = (event: ErrorEvent) => {
    if (isResizeNotice(event)) return;
    reportError(event.error ?? event.message, 'window.onerror');
  };
  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    reportError(event.reason, 'window.unhandledrejection');
  };
  const onPreloadError = (event: Event) => {
    const payload =
      'payload' in event ? Reflect.get(event, 'payload') : 'vite:preloadError';
    recordExperience('screen-download', false);
    reportError(payload, 'vite:preloadError');
  };
  document.addEventListener('click', startInteraction, true);
  document.addEventListener('submit', startInteraction, true);
  window.addEventListener('popstate', recordRouteChange);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onUnhandledRejection);
  window.addEventListener('vite:preloadError', onPreloadError);
  const removeTiming = installInteractionTiming({
    timeOriginMs: args.timeOriginMs,
    targetName: interactionTargetName,
  });
  setInteractionRequestRunner((traceparent, run) => {
    const parent = deserializeTraceContext(traceparent);
    return parent === undefined ? run() : context.with(parent, run);
  });
  return () => {
    setInteractionRequestRunner(null);
    removeTiming();
    document.removeEventListener('click', startInteraction, true);
    document.removeEventListener('submit', startInteraction, true);
    window.removeEventListener('popstate', recordRouteChange);
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onUnhandledRejection);
    window.removeEventListener('vite:preloadError', onPreloadError);
  };
}
