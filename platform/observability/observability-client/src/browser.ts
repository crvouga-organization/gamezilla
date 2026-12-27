// @io-wall-ok network

import {
  context,
  propagation,
  type Span,
  SpanKind,
  type Tracer,
  type TracerProvider,
  trace,
} from '@opentelemetry/api';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import {
  FetchInstrumentation,
  type FetchInstrumentationConfig,
} from '@opentelemetry/instrumentation-fetch';
import {
  parseUrl,
  shouldPropagateTraceHeaders,
  WebTracerProvider,
} from '@opentelemetry/sdk-trace-web';
import type { PageLifecycle } from '@platform/browser-shared/page-lifecycle';
import type {
  TelemetryOptions,
  TelemetryRuntime,
} from '@platform/observability-runtime-shared/options';
import { createProviderConfig } from '@platform/observability-runtime-shared/provider-options';
import { createSignals } from '@platform/observability-runtime-shared/signals';
import { ATTR } from '@platform/observability-shared/attributes';
import { withSpan } from '@platform/observability-shared/span';
import {
  LAYOUT_STABILITY_EVENT,
  WEB_VITAL_EVENT,
} from '@platform/observability-shared/web-vital';

type TraceHeaderUrls =
  FetchInstrumentationConfig['propagateTraceHeaderCorsUrls'];

type BrowserFetch = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

function handoffProvider(provider: TracerProvider) {
  let ready: Span | undefined;
  const handingOver = (tracer: Tracer): Tracer => ({
    startSpan: (name, options, parent) => {
      const span = ready;
      ready = undefined;
      if (span === undefined) return tracer.startSpan(name, options, parent);
      return span.updateName(name).setAttributes(options?.attributes ?? {});
    },
    startActiveSpan: tracer.startActiveSpan.bind(tracer),
  });
  return {
    provider: {
      getTracer: (...args: Parameters<TracerProvider['getTracer']>) =>
        handingOver(provider.getTracer(...args)),
    },
    run<T>(span: Span, request: () => T): T {
      ready = span;
      try {
        return request();
      } finally {
        ready = undefined;
      }
    },
  };
}

function withTraceHeaders(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  urls: TraceHeaderUrls
): readonly [RequestInfo | URL, RequestInit | undefined] {
  const url = parseUrl(input instanceof Request ? input.url : String(input));
  if (!shouldPropagateTraceHeaders(url.href, urls)) return [input, init];
  const inPlace = input instanceof Request && init === undefined;
  const headers = inPlace
    ? input.headers
    : new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined)
      );
  propagation.inject(context.active(), headers, {
    set: (carrier, key, value) => carrier.set(key, value),
  });
  return [input, inPlace ? undefined : { ...init, headers }];
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  const method =
    init?.method ?? (input instanceof Request ? input.method : 'GET');
  return method.toUpperCase();
}

type FetchSlot = {
  readonly current: () => BrowserFetch;
  readonly replace: (next: BrowserFetch) => void;
};

export function installFetchTracing(args: {
  readonly slot: FetchSlot;
  readonly provider: TracerProvider;
  readonly propagateTraceHeaderCorsUrls?: TraceHeaderUrls;
}): () => void {
  const urls = args.propagateTraceHeaderCorsUrls;
  const plain = args.slot.current();
  const handoff = handoffProvider(args.provider);
  const unregister = registerInstrumentations({
    tracerProvider: handoff.provider,
    instrumentations: [
      new FetchInstrumentation(
        urls === undefined ? {} : { propagateTraceHeaderCorsUrls: urls }
      ),
    ],
  });
  const recorded = args.slot.current();
  if (recorded === plain) return unregister;
  const tracer = args.provider.getTracer('browser-fetch');
  let active = true;
  const traced: BrowserFetch = (input, init) => {
    if (!active) return plain(input, init);
    const span = tracer.startSpan(requestMethod(input, init), {
      kind: SpanKind.CLIENT,
    });
    if (span.isRecording())
      return handoff.run(span, () => recorded(input, init));
    return context.with(trace.setSpan(context.active(), span), () =>
      plain(...withTraceHeaders(input, init, urls))
    );
  };
  args.slot.replace(traced);
  return () => {
    active = false;
    if (args.slot.current() === traced) args.slot.replace(plain);
    unregister();
  };
}

const BROWSER_EVENTS = [WEB_VITAL_EVENT, LAYOUT_STABILITY_EVENT] as const;

export const CONTEXT_CAPABILITY = 'callback' as const;

type BrowserTelemetryOptions = Omit<TelemetryOptions, 'otlpHeaders'> & {
  readonly page?: Pick<PageLifecycle, 'onVisibility'>;
  readonly instrumentFetch?: boolean;
  readonly propagateTraceHeaderCorsUrls?: FetchInstrumentationConfig['propagateTraceHeaderCorsUrls'];
};

export type BrowserTelemetry = TelemetryRuntime & {
  readonly provider: WebTracerProvider;
};

const PAGE_FETCH: FetchSlot = {
  current: () => globalThis.fetch,
  replace: (next) => {
    globalThis.fetch = Object.assign(next, globalThis.fetch);
  },
};

export function instrumentFetch(fetchFn: BrowserFetch): BrowserFetch {
  return (input, init) =>
    withSpan(
      'http.client.request',
      async (span) => {
        const headers = new Headers(
          input instanceof Request ? input.headers : init?.headers
        );
        propagation.inject(context.active(), headers, {
          set: (carrier, key, value) => carrier.set(key, value),
        });
        const method =
          (input instanceof Request ? input.method : init?.method) ?? 'GET';
        span.setAttribute(ATTR.HTTP_REQUEST_METHOD, method);
        const response = await fetchFn(input, { ...init, headers });
        span.setAttribute(ATTR.HTTP_RESPONSE_STATUS_CODE, response.status);
        return response;
      },
      { [ATTR.HTTP_REQUEST_METHOD]: 'GET' }
    );
}

export function createBrowserTelemetry(
  options: BrowserTelemetryOptions
): BrowserTelemetry {
  const provider = new WebTracerProvider(
    createProviderConfig(options, 'batch')
  );
  if (options.registerGlobal !== false) {
    provider.register(
      options.contextManager === undefined
        ? undefined
        : { contextManager: options.contextManager }
    );
  }
  const signals = createSignals(
    {
      ...options,
      eventContracts: [
        ...BROWSER_EVENTS,
        ...(options.eventContracts ?? []).filter(
          (event) => !BROWSER_EVENTS.some(({ name }) => name === event.name)
        ),
      ],
    },
    false
  );
  const unregisterFetch =
    options.instrumentFetch === false
      ? undefined
      : installFetchTracing({
          slot: PAGE_FETCH,
          provider,
          ...(options.propagateTraceHeaderCorsUrls === undefined
            ? {}
            : {
                propagateTraceHeaderCorsUrls:
                  options.propagateTraceHeaderCorsUrls,
              }),
        });
  const flushOnHidden = () => {
    void Promise.allSettled([provider.forceFlush(), signals.forceFlush()]);
  };
  const stopListening = options.page?.onVisibility(flushOnHidden);
  return {
    provider,
    forceFlush: async () => {
      await Promise.all([provider.forceFlush(), signals.forceFlush()]);
    },
    async shutdown() {
      stopListening?.();
      unregisterFetch?.();
      await Promise.all([provider.shutdown(), signals.shutdown()]);
    },
  };
}
