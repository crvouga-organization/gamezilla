import type { Context, Span, SpanOptions, Tracer } from '@opentelemetry/api';
import { RecordingSpan } from './recording-span';

export class RecordingTracer implements Tracer {
  readonly events: string[];

  constructor(events: string[]) {
    this.events = events;
  }

  startSpan(): Span {
    throw new Error('merge tracing starts spans only through startActiveSpan');
  }

  startActiveSpan<Result>(
    name: string,
    callback: (span: Span) => Result
  ): Result;
  startActiveSpan<Result>(
    name: string,
    options: SpanOptions,
    callback: (span: Span) => Result
  ): Result;
  startActiveSpan<Result>(
    name: string,
    options: SpanOptions,
    context: Context,
    callback: (span: Span) => Result
  ): Result;
  startActiveSpan<Result>(
    name: string,
    second: SpanOptions | ((span: Span) => Result),
    third?: Context | ((span: Span) => Result),
    fourth?: (span: Span) => Result
  ): Result {
    const callback =
      typeof second === 'function'
        ? second
        : typeof third === 'function'
          ? third
          : fourth;
    if (callback === undefined) {
      throw new Error('startActiveSpan requires a callback');
    }
    this.events.push(`start:${name}`);
    return callback(new RecordingSpan(name, this.events));
  }
}
