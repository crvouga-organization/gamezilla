import { AsyncLocalStorage } from 'node:async_hooks';
import {
  type Context,
  type ContextManager,
  context,
  propagation,
  ROOT_CONTEXT,
  trace,
} from '@opentelemetry/api';
import {
  CompositePropagator,
  W3CBaggagePropagator,
  W3CTraceContextPropagator,
} from '@opentelemetry/core';
import { BasicTracerProvider } from '@opentelemetry/sdk-trace-base';
import type { TelemetryRuntime } from '@platform/observability-runtime-shared/options';
import { createProviderConfig } from '@platform/observability-runtime-shared/provider-options';
import { createSignals } from '@platform/observability-runtime-shared/signals';
import {
  type WorkerTelemetryOptions,
  workerExporterOptions,
} from '@platform/observability-runtime-shared/worker-exporters';

export const CONTEXT_CAPABILITY = 'async-context' as const;

type ExecutionWaitUntil = (promise: Promise<unknown>) => void;

export type WorkerTelemetry = TelemetryRuntime & {
  readonly provider: BasicTracerProvider;
  readonly flushWith: (waitUntil: ExecutionWaitUntil) => void;
};

function isCallable<T>(
  value: T
): value is T & ((...args: unknown[]) => unknown) {
  return typeof value === 'function';
}

function createWorkerAsyncContextManager(): ContextManager {
  const storage = new AsyncLocalStorage<Context>();
  const manager: ContextManager = {
    active: () => storage.getStore() ?? ROOT_CONTEXT,
    with<A extends unknown[], F extends (...args: A) => ReturnType<F>>(
      ctx: Context,
      fn: F,
      thisArg?: ThisParameterType<F>,
      ...args: A
    ): ReturnType<F> {
      return storage.run(ctx, () => fn.apply(thisArg, args));
    },
    bind<T>(ctx: Context, target: T): T {
      if (!isCallable(target)) return target;
      return storage.run(ctx, () => AsyncLocalStorage.bind(target));
    },
    enable: () => manager,
    disable: () => {
      storage.disable();
      return manager;
    },
  };
  return manager;
}

export function extractRequestContext(headers: Headers): Context {
  return propagation.extract(ROOT_CONTEXT, headers, {
    keys: (carrier) => [...carrier.keys()],
    get: (carrier, key) => carrier.get(key) ?? undefined,
  });
}

export function injectRequestHeaders(
  headers: Headers,
  source: Context = context.active()
): void {
  propagation.inject(source, headers, {
    set: (carrier, key, value) => carrier.set(key, value),
  });
}

export function createWorkerTelemetry(
  options: WorkerTelemetryOptions
): WorkerTelemetry {
  const configured = workerExporterOptions(options);
  const provider = new BasicTracerProvider(
    createProviderConfig(configured, 'flush')
  );
  if (options.registerGlobal !== false) {
    trace.setGlobalTracerProvider(provider);
    context.setGlobalContextManager(
      (options.contextManager ?? createWorkerAsyncContextManager()).enable()
    );
    propagation.setGlobalPropagator(
      new CompositePropagator({
        propagators: [
          new W3CTraceContextPropagator(),
          new W3CBaggagePropagator(),
        ],
      })
    );
  }
  const signals = createSignals(configured, true);
  return {
    provider,
    forceFlush: async () => {
      await Promise.all([provider.forceFlush(), signals.forceFlush()]);
    },
    shutdown: async () => {
      await Promise.all([provider.shutdown(), signals.shutdown()]);
    },
    flushWith(waitUntil) {
      waitUntil(Promise.all([provider.forceFlush(), signals.forceFlush()]));
    },
  };
}

export { createWorkerMetrics } from '@platform/observability-runtime-shared/signals';
export { createDeltaJsonMetricExporter } from '@platform/observability-runtime-shared/worker-exporters';
