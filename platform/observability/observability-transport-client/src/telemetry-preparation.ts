import { type ActorRef, openRemoteActor } from '@platform/actor-shared/actor';
import type { PageLifecycle } from '@platform/browser-shared/page-lifecycle';
import type { Timers } from '@platform/clock-shared/types';
import type { PrepareOtlp } from '@platform/observability-runtime-shared/http-otlp-exporter';
import {
  logBatch,
  metricBatch,
  type TelemetryBatch,
  telemetryBatch,
  traceBatch,
} from './telemetry-snapshot';

const MIN_BATCH = 32;
const MAX_PENDING_BATCHES = 8;
const IDLE_MS = 30_000;
const PREPARE_MS = 1000;
type Encoder = ActorRef<TelemetryBatch, ArrayBuffer>;

export function browserTelemetryPreparation(
  page: PageLifecycle,
  timers: Timers
) {
  let actor: Encoder | null = null;
  let idle: unknown;
  function stop() {
    timers.clearTimeout(idle);
    actor?.stop();
    actor = null;
  }
  const { active, dispose } = observePage(page, stop);
  async function run(
    encoder: Encoder,
    snapshot: () => TelemetryBatch,
    signal: AbortSignal
  ) {
    timers.clearTimeout(idle);
    const timeout = timers.setTimeout(encoder.stop, PREPARE_MS);
    try {
      return await encoder.ask(snapshot(), { signal });
    } catch {
      if (actor === encoder) stop();
      return null;
    } finally {
      timers.clearTimeout(timeout);
      if (actor === encoder && !encoder.pending())
        idle = timers.setTimeout(stop, IDLE_MS);
    }
  }

  function prepare<T>(
    size: (payload: T) => number,
    snapshot: (payload: T) => TelemetryBatch
  ): PrepareOtlp<T> {
    return (payload, signal) => {
      if (!active() || size(payload) < MIN_BATCH) return null;
      actor ??= openRemoteActor(telemetryBatch);
      if (!actor || actor.pending() >= MAX_PENDING_BATCHES) return null;
      return run(actor, () => snapshot(payload), signal);
    };
  }

  return {
    traces: prepare((spans) => spans.length, traceBatch),
    logs: prepare((records) => records.length, logBatch),
    metrics: prepare(
      (data) =>
        data.scopeMetrics.reduce(
          (size, scope) =>
            size +
            scope.metrics.reduce(
              (count, metric) => count + metric.dataPoints.length,
              0
            ),
          0
        ),
      metricBatch
    ),
    dispose,
  };
}

function observePage(page: PageLifecycle, stop: () => void) {
  let leaving = false;
  // A pagehide may precede visibilitychange. Release pending work to the
  // inline serializer before the SDK's flush, including when entering BFCache.
  const leave = page.onLeave(
    () => {
      leaving = true;
      stop();
    },
    { first: true }
  );
  const resume = page.onReturn(() => {
    leaving = false;
  });
  const visibility = page.onVisibility(
    (hidden) => {
      if (hidden) stop();
    },
    { first: true }
  );

  return {
    active: () => !leaving && !page.isHidden(),
    dispose() {
      leaving = true;
      leave();
      resume();
      visibility();
      stop();
    },
  };
}
