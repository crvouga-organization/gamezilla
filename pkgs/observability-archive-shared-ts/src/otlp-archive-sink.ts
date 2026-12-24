import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import { writeTelemetryDocument } from './telemetry-archive';
import {
  assertTelemetryEnvironment,
  signalOfPath,
  type TelemetrySignal,
} from './telemetry-archive-keys';

const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

export const OTLP_ARCHIVE_ORIGIN = 'https://telemetry-archive.invalid';

export const OTLP_ARCHIVE_URLS: Readonly<Record<TelemetrySignal, string>> = {
  traces: `${OTLP_ARCHIVE_ORIGIN}/v1/traces`,
  logs: `${OTLP_ARCHIVE_ORIGIN}/v1/logs`,
  metrics: `${OTLP_ARCHIVE_ORIGIN}/v1/metrics`,
};

export function isOtlpArchiveUrl(url: string): boolean {
  return url.startsWith(`${OTLP_ARCHIVE_ORIGIN}/`);
}

export type OtlpArchiveSinkOptions = {
  readonly store: ObjectStore;
  readonly environment: string;
  readonly now: () => number;
  readonly id: () => string;
  readonly fallback?: HttpClient;
};

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

async function bodyOf(
  input: RequestInfo | URL,
  init: RequestInit | undefined
): Promise<Uint8Array> {
  const request =
    input instanceof Request && init === undefined
      ? input
      : new Request(urlOf(input), init);
  const bytes = await request.arrayBuffer();
  assert.inRange(
    bytes.byteLength,
    0,
    MAX_DOCUMENT_BYTES,
    'OTLP export request is too large to archive'
  );
  return new Uint8Array(bytes);
}

function otlpOk(): Response {
  return new Response('{}', {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

export function createOtlpArchiveHttp(
  options: OtlpArchiveSinkOptions
): HttpClient {
  assertTelemetryEnvironment(options.environment);
  return {
    async fetch(input, init) {
      const url = urlOf(input);
      if (!isOtlpArchiveUrl(url)) {
        if (options.fallback !== undefined)
          return options.fallback.fetch(input, init);
        return new Response('not an archive URL', { status: 404 });
      }
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();
      const signal = signalOfPath(new URL(url).pathname);
      if (method !== 'POST' || signal === null)
        return new Response('OTLP/HTTP POST to /v1/<signal> required', {
          status: 404,
        });
      const body = await bodyOf(input, init);
      if (body.byteLength === 0) return otlpOk();
      await writeTelemetryDocument(options.store, {
        environment: options.environment,
        signal,
        atMs: options.now(),
        id: options.id(),
        body,
      });
      return otlpOk();
    },
  };
}
