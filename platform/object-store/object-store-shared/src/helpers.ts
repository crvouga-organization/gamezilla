import { assert } from '@platform/assert-shared/singleton';
import type { ObjectStore } from './interface';

export async function objectSize(
  store: ObjectStore,
  key: string
): Promise<number | null> {
  if (store.size) return store.size(key);
  const stored = await store.get(key);
  if (!stored) return null;
  await stored.body.cancel();
  return stored.size;
}

export async function readBytes(
  stream: ReadableStream<Uint8Array>
): Promise<Uint8Array> {
  const buffer = await new Response(stream).arrayBuffer();
  assert.nonNegativeInteger(
    buffer.byteLength,
    'object stream byte length must be non-negative'
  );
  return new Uint8Array(buffer, 0, buffer.byteLength);
}

export async function readUtf8(
  store: ObjectStore,
  key: string
): Promise<string | null> {
  const obj = await store.get(key);
  if (obj === null) return null;
  const bytes = await readBytes(obj.body);
  return new TextDecoder().decode(bytes);
}

export async function writeUtf8(
  store: ObjectStore,
  key: string,
  text: string,
  contentType = 'text/plain; charset=utf-8'
): Promise<void> {
  await store.put(key, new TextEncoder().encode(text), contentType);
}

export async function readObjectBytes(
  store: ObjectStore,
  key: string
): Promise<Uint8Array | null> {
  const obj = await store.get(key);
  if (obj === null) return null;
  return readBytes(obj.body);
}
