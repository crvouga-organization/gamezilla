import { createHash, createHmac } from 'node:crypto';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';

type Bytes = ArrayBuffer | ArrayBufferView;
type Algorithm = string | { readonly name: string; readonly hash?: unknown };

const NAMES = ['digest', 'importKey', 'sign', 'verify'] as const;
const secrets = new WeakMap<object, Uint8Array>();

function bytesOf(data: Bytes): Uint8Array {
  const { buffer, byteOffset, byteLength } = ArrayBuffer.isView(data)
    ? data
    : new DataView(data);
  return new Uint8Array(buffer, byteOffset, byteLength);
}

function answer(bytes: Uint8Array): Promise<ArrayBuffer> {
  return Promise.resolve(bytes.slice().buffer);
}

function expectName(algorithm: Algorithm, name: string): void {
  const given = typeof algorithm === 'string' ? algorithm : algorithm.name;
  assert.ok(given === name, `${given} still needs a thread, not only ${name}`);
}

function signatureOf(key: object, data: Bytes): Buffer {
  const secret = present(secrets.get(key), 'a key that was imported here');
  return createHmac('sha256', secret).update(bytesOf(data)).digest();
}

const AT_ONCE = {
  digest: (algorithm: Algorithm, data: Bytes) => {
    expectName(algorithm, 'SHA-256');
    return answer(createHash('sha256').update(bytesOf(data)).digest());
  },
  importKey: (_format: string, secret: Bytes, algorithm: Algorithm) => {
    expectName(algorithm, 'HMAC');
    const key = { type: 'secret' };
    secrets.set(key, bytesOf(secret).slice());
    return Promise.resolve(key);
  },
  sign: (_algorithm: Algorithm, key: object, data: Bytes) =>
    answer(signatureOf(key, data)),
  verify: (_algorithm: Algorithm, key: object, signature: Bytes, data: Bytes) =>
    Promise.resolve(signatureOf(key, data).equals(bytesOf(signature))),
};

function replaceIn(owner: object, functions: object): void {
  for (const name of NAMES)
    Reflect.set(owner, name, Reflect.get(functions, name));
}

export async function withoutCryptoThreads<T>(
  work: () => Promise<T>
): Promise<T> {
  const { subtle } = globalThis.crypto;
  const prototype: object | null = Object.getPrototypeOf(subtle);
  const owner = present(prototype, 'the prototype of WebCrypto');
  const { digest, importKey, sign, verify } = subtle;
  replaceIn(owner, AT_ONCE);
  try {
    return await work();
  } finally {
    replaceIn(owner, { digest, importKey, sign, verify });
  }
}
