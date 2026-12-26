import type { ISerializer } from '@opentelemetry/otlp-transformer';
import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import type { HttpClient } from '@platform/http-client-shared/types';
import { acknowledgementBytes } from './otlp-acknowledgement';

type Outcome = { readonly code: 0 | 1; readonly error?: Error };

export class HttpOtlpExporter<T, R> {
  readonly #pending = new Set<Promise<void>>();
  #failure: Error | undefined;
  #closed = false;

  constructor(
    private readonly config: {
      readonly url: string;
      readonly headers: Readonly<Record<string, string>>;
      readonly serializer: ISerializer<T, R>;
      readonly rejected: (response: R) => number;
    },
    private readonly http: OtlpTransport<T>,
    private readonly timers: Timers
  ) {}

  export(payload: T, callback: (outcome: Outcome) => void): void {
    assert.ok(
      typeof callback === 'function',
      'OTLP export requires a callback function'
    );
    if (this.#closed) {
      callback({ code: 1, error: new Error('OTLP exporter is closed') });
      return;
    }
    const operation = this.send(payload).then(
      () => callback({ code: 0 }),
      (cause: unknown) => {
        const error = cause instanceof Error ? cause : new Error(String(cause));
        this.#failure ??= error;
        callback({ code: 1, error });
      }
    );
    this.#pending.add(operation);
    void operation.then(
      () => this.#pending.delete(operation),
      () => this.#pending.delete(operation)
    );
  }

  async forceFlush(): Promise<void> {
    assert.defined(this.http, 'OTLP exporter requires an HTTP client');
    await Promise.all(this.#pending);
    const error = this.#failure;
    this.#failure = undefined;
    if (error !== undefined) throw error;
  }

  async shutdown(): Promise<void> {
    assert.defined(this.http, 'OTLP exporter requires an HTTP client');
    this.#closed = true;
    await this.forceFlush();
  }

  private async send(payload: T): Promise<void> {
    const abort = new AbortController();
    let timer: unknown;
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = this.timers.setTimeout(() => {
        abort.abort();
        reject(new Error('OTLP acknowledgement timed out'));
      }, 5000);
    });
    const request = this.request(payload, abort.signal);
    try {
      await Promise.race([request, deadline]);
    } catch (error) {
      abort.abort();
      await request.catch(() => undefined);
      throw error;
    } finally {
      this.timers.clearTimeout(timer);
    }
  }

  private async request(payload: T, signal: AbortSignal): Promise<void> {
    const response = await postOtlp(
      { http: this.http, payload, serializer: this.config.serializer, signal },
      (body) =>
        this.http.fetch(this.config.url, {
          method: 'POST',
          headers: {
            ...this.config.headers,
            'content-type': 'application/json',
          },
          body,
          signal,
        })
    );
    if (!response.ok || signal.aborted) {
      await response.body?.cancel();
      throw new Error(`OTLP export rejected (${response.status})`);
    }
    const bytes = await acknowledgementBytes(response, signal);
    if (bytes.byteLength === 0) return;
    const document: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (
      document === null ||
      typeof document !== 'object' ||
      Array.isArray(document)
    )
      throw new Error('Invalid OTLP acknowledgement');
    const rejected = this.config.rejected(
      this.config.serializer.deserializeResponse(bytes)
    );
    if (!Number.isSafeInteger(rejected) || rejected !== 0)
      throw new Error('OTLP records rejected');
  }
}

export type PrepareOtlp<T> = (
  payload: T,
  signal: AbortSignal
) => Promise<ArrayBuffer | null> | null;

export type OtlpTransport<T> = HttpClient & {
  readonly prepare?: PrepareOtlp<T>;
};

export async function postOtlp<T>(
  args: {
    readonly http: OtlpTransport<T>;
    readonly signal: AbortSignal;
    readonly payload: T;
    readonly serializer: ISerializer<T, unknown>;
  },
  send: (body: ArrayBuffer) => Promise<Response>
): Promise<Response> {
  const pending = args.http.prepare?.(args.payload, args.signal);
  const prepared = pending ? await pending : null;
  args.signal.throwIfAborted();
  if (prepared) return send(prepared);
  const bytes = args.serializer.serializeRequest(args.payload);
  if (bytes === undefined) throw new Error('OTLP serialization failed');
  const body =
    bytes.buffer instanceof ArrayBuffer &&
    bytes.buffer.byteLength === bytes.byteLength
      ? bytes.buffer
      : bytes.slice().buffer;
  return send(body);
}
