import type { ISerializer } from '@opentelemetry/otlp-transformer';
import type { HttpClient } from '@platform/http-client-shared/types';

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
