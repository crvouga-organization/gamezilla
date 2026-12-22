import { SpanStatusCode, TraceFlags } from '@opentelemetry/api';
import type {
  ReadableSpan,
  SpanExporter,
  SpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { FlushExportQueue } from './flush-export-queue';

export const MAX_HELD_SPANS = 2_000;

type HeldTrace = { readonly spans: ReadableSpan[]; failed: boolean };

export type FailedTraceBuffer = {
  readonly add: (span: ReadableSpan) => void;
  readonly takeFailed: () => readonly ReadableSpan[];
};

export function createFailedTraceBuffer(): FailedTraceBuffer {
  const traces = new Map<string, HeldTrace>();
  let held = 0;

  const dropOldest = () => {
    for (const [traceId, trace] of traces) {
      if (held <= MAX_HELD_SPANS) return;
      traces.delete(traceId);
      held -= trace.spans.length;
    }
  };

  return {
    add: (span) => {
      const { traceId } = span.spanContext();
      const trace = traces.get(traceId) ?? { spans: [], failed: false };
      trace.spans.push(span);
      trace.failed ||= span.status.code === SpanStatusCode.ERROR;
      traces.set(traceId, trace);
      held += 1;
      dropOldest();
    },
    takeFailed: () => {
      assert.nonNegativeInteger(held, 'held span count must be valid');
      const failed = [...traces.values()].filter((trace) => trace.failed);
      traces.clear();
      held = 0;
      return failed.flatMap((trace) => trace.spans);
    },
  };
}

export class FlushSpanProcessor implements SpanProcessor {
  private readonly queue: FlushExportQueue<ReadableSpan>;
  private readonly unsampled = createFailedTraceBuffer();

  constructor(exporter: SpanExporter) {
    assert.defined(exporter, 'flush span processor requires an exporter');
    this.queue = new FlushExportQueue(exporter);
  }

  onStart(): void {}

  onEnd(span: ReadableSpan): void {
    if ((span.spanContext().traceFlags & TraceFlags.SAMPLED) !== 0)
      this.queue.add(span);
    else this.unsampled.add(span);
  }

  forceFlush(): Promise<void> {
    for (const span of this.unsampled.takeFailed()) this.queue.add(span);
    return this.queue.forceFlush();
  }
  shutdown(): Promise<void> {
    for (const span of this.unsampled.takeFailed()) this.queue.add(span);
    return this.queue.shutdown();
  }
}
