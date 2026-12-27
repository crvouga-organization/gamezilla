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
} from '@opentelemetry/sdk-trace-web';

type TraceHeaderUrls =
  FetchInstrumentationConfig['propagateTraceHeaderCorsUrls'];

export type BrowserFetch = (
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

export type FetchSlot = {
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
