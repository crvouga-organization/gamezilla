import type { JsonWebKey, KeyObject } from 'node:crypto';
import {
  createHash,
  createHmac,
  createPrivateKey,
  sign as signNow,
} from 'node:crypto';
import { present } from '@platform/assert-shared/present';

type Bytes = ArrayBuffer | ArrayBufferView;
type Subtle = Pick<SubtleCrypto, 'digest' | 'importKey' | 'sign' | 'verify'>;
type Steady = {
  readonly digest: (algorithm: unknown, data: Bytes) => unknown;
  readonly importKey: (...args: ImportKeyArgs) => unknown;
  readonly sign: (algorithm: unknown, key: object, data: Bytes) => unknown;
  readonly verify: (...args: VerifyArgs) => unknown;
};
type ImportKeyArgs = readonly [
  format: unknown,
  data: unknown,
  algorithm: unknown,
  extractable: boolean,
  usages: readonly KeyUsage[],
];
type VerifyArgs = readonly [
  algorithm: unknown,
  key: object,
  signature: Bytes,
  data: Bytes,
];
type KnownKey =
  | { readonly secret: Uint8Array }
  | { readonly signer: KeyObject };

const SHA_256 = 'SHA-256';
const HMAC = 'HMAC';
const RSA = 'RSASSA-PKCS1-v1_5';
const PATCHED = ['digest', 'importKey', 'sign', 'verify'] as const;
const keys = new WeakMap<object, KnownKey>();

function bytesOf(data: Bytes): Uint8Array {
  const { buffer, byteOffset, byteLength } = ArrayBuffer.isView(data)
    ? data
    : new DataView(data);
  return new Uint8Array(buffer, byteOffset, byteLength);
}

function bufferOf(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer;
}

function isNamed(algorithm: unknown, name: string): boolean {
  if (typeof algorithm === 'string') return algorithm === name;
  return (
    typeof algorithm === 'object' &&
    algorithm !== null &&
    'name' in algorithm &&
    algorithm.name === name
  );
}

function hashesWithSha256(algorithm: unknown): boolean {
  return (
    typeof algorithm === 'object' &&
    algorithm !== null &&
    'hash' in algorithm &&
    isNamed(algorithm.hash, SHA_256)
  );
}

const RSA_FIELDS = ['kty', 'n', 'e', 'd', 'p', 'q', 'dp', 'dq', 'qi'] as const;

function privateRsaKey(data: object): KeyObject {
  const key: JsonWebKey = {};
  for (const field of RSA_FIELDS) {
    const value: unknown = Reflect.get(data, field);
    if (typeof value === 'string') key[field] = value;
  }
  return createPrivateKey({ key, format: 'jwk' });
}

function secretIn(data: unknown): KnownKey | null {
  return ArrayBuffer.isView(data) || data instanceof ArrayBuffer
    ? { secret: bytesOf(data).slice() }
    : null;
}

function signerIn(data: unknown): KnownKey | null {
  return typeof data === 'object' && data !== null && 'd' in data
    ? { signer: privateRsaKey(data) }
    : null;
}

function readKey(
  format: unknown,
  data: unknown,
  algorithm: unknown
): KnownKey | null {
  if (!hashesWithSha256(algorithm)) return null;
  if (format === 'raw' && isNamed(algorithm, HMAC)) return secretIn(data);
  if (format === 'jwk' && isNamed(algorithm, RSA)) return signerIn(data);
  return null;
}

function signatureOf(key: KnownKey, data: Bytes): Uint8Array {
  return 'secret' in key
    ? createHmac('sha256', key.secret).update(bytesOf(data)).digest()
    : signNow('sha256', bytesOf(data), key.signer);
}

function threadless(real: SubtleCrypto, original: Subtle): Steady {
  return {
    importKey: (...args) => {
      const [format, data, algorithm, extractable, usages] = args;
      const known = extractable ? null : readKey(format, data, algorithm);
      if (known === null) return Reflect.apply(original.importKey, real, args);
      const isSecret = 'secret' in known;
      const key: CryptoKey = {
        type: isSecret ? 'secret' : 'private',
        extractable,
        algorithm: { name: isSecret ? HMAC : RSA },
        usages: [...usages],
      };
      keys.set(key, known);
      return Promise.resolve(key);
    },
    digest: (...args) => {
      const [algorithm, data] = args;
      if (!isNamed(algorithm, SHA_256))
        return Reflect.apply(original.digest, real, args);
      const digest = createHash('sha256').update(bytesOf(data)).digest();
      return Promise.resolve(bufferOf(digest));
    },
    sign: (...args) => {
      const [, key, data] = args;
      const known = keys.get(key);
      return known === undefined
        ? Reflect.apply(original.sign, real, args)
        : Promise.resolve(bufferOf(signatureOf(known, data)));
    },
    verify: (...args) => {
      const [, key, signature, data] = args;
      const known = keys.get(key);
      if (known === undefined || 'signer' in known)
        return Reflect.apply(original.verify, real, args);
      const expected = signatureOf(known, data);
      const given = bytesOf(signature);
      return Promise.resolve(
        given.byteLength === expected.byteLength &&
          given.every((byte, at) => byte === expected[at])
      );
    },
  };
}

function putFunctions(owner: object, functions: Subtle | Steady): void {
  for (const name of PATCHED) Reflect.set(owner, name, functions[name]);
}

export async function withoutCryptoThreads<T>(
  work: () => Promise<T>
): Promise<T> {
  const real = globalThis.crypto.subtle;
  const prototype: object | null = Object.getPrototypeOf(real);
  const owner = present(prototype, 'the prototype of WebCrypto');
  const { digest, importKey, sign, verify } = real;
  const original: Subtle = { digest, importKey, sign, verify };
  putFunctions(owner, threadless(real, original));
  try {
    return await work();
  } finally {
    putFunctions(owner, original);
  }
}
