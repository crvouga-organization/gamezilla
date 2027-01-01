import { assert } from '@platform/assert-shared/singleton';
import { readUtf8 } from '@platform/object-store-shared/helpers';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import {
  hourPrefix,
  rawKey,
  type TelemetrySignal,
} from './telemetry-archive-keys';

export type TelemetryStore = ObjectStore;

export async function writeTelemetryDocument(
  store: ObjectStore,
  input: {
    readonly environment: string;
    readonly signal: TelemetrySignal;
    readonly atMs: number;
    readonly id: string;
    readonly body: Uint8Array;
  }
): Promise<string> {
  assert.ok(input.body.byteLength > 0, 'telemetry document must not be empty');
  const key = rawKey(input);
  await store.put(key, input.body, 'application/json');
  return key;
}

export class InvalidArchiveDocument extends Error {}

function parseDocument(key: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new InvalidArchiveDocument(`telemetry archive: ${key} is not JSON`);
  }
}

export async function readJsonObject(
  store: ObjectStore,
  key: string
): Promise<unknown> {
  const text = await readUtf8(store, key);
  return text === null ? null : parseDocument(key, text);
}

export async function readHourKeys(
  store: ObjectStore,
  environment: string,
  signal: TelemetrySignal,
  atMs: number
): Promise<readonly string[]> {
  const keys = await store.listKeys(hourPrefix(environment, signal, atMs));
  return keys.filter((key) => key.endsWith('.json'));
}

export async function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>
): Promise<readonly R[]> {
  assert.ok(limit > 0, 'concurrency limit must be positive');
  const out: R[] = [];
  const batches = Math.ceil(items.length / limit);
  for (let batch = 0; batch < batches; batch++) {
    const slice = items.slice(batch * limit, (batch + 1) * limit);
    out.push(...(await Promise.all(slice.map(work))));
  }
  return out;
}
