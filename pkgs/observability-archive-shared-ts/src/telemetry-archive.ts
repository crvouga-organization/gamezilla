import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { readUtf8 } from '@pkgs/object-store-root-shared-ts/helpers';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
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

function parseDocument(key: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`telemetry archive: ${key} is not JSON`);
  }
}

export async function readJsonObject(
  store: ObjectStore,
  key: string
): Promise<unknown> {
  const text = await readUtf8(store, key);
  return text === null ? null : parseDocument(key, text);
}

export async function readHourDocuments(
  store: ObjectStore,
  environment: string,
  signal: TelemetrySignal,
  atMs: number
): Promise<readonly unknown[]> {
  const keys = await store.listKeys(hourPrefix(environment, signal, atMs));
  const documents = await mapLimited(
    keys.filter((key) => key.endsWith('.json')),
    16,
    (key) => readJsonObject(store, key)
  );
  return documents.filter((document) => document !== null);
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
