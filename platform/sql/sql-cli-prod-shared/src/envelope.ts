import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export type WebCrypto = Pick<Crypto, 'subtle' | 'getRandomValues'>;

export type EnvelopeKeyPair = {
  readonly publicKey: string;
  readonly privateKey: CryptoKey;
};

const RSA = {
  name: 'RSA-OAEP',
  modulusLength: 3072,
  publicExponent: new Uint8Array([1, 0, 1]),
  hash: 'SHA-256',
} as const;
const AES = { name: 'AES-GCM', length: 256 } as const;
const VERSION = 'v1';

export async function createEnvelopeKeyPair(
  webCrypto: WebCrypto
): Promise<EnvelopeKeyPair> {
  const pair = await webCrypto.subtle.generateKey(RSA, true, [
    'encrypt',
    'decrypt',
  ]);
  const spki = await webCrypto.subtle.exportKey('spki', pair.publicKey);
  return { publicKey: toBase64Url(spki), privateKey: pair.privateKey };
}

export async function exportPrivateKey(
  webCrypto: WebCrypto,
  key: CryptoKey
): Promise<string> {
  return toBase64Url(await webCrypto.subtle.exportKey('pkcs8', key));
}

export function importPrivateKey(
  webCrypto: WebCrypto,
  pkcs8: string
): Promise<CryptoKey> {
  return webCrypto.subtle.importKey(
    'pkcs8',
    fromBase64Url(pkcs8.trim()),
    RSA,
    false,
    ['decrypt']
  );
}

export async function seal(
  webCrypto: WebCrypto,
  publicKey: string,
  text: string
): Promise<string> {
  const recipient = await webCrypto.subtle.importKey(
    'spki',
    fromBase64Url(publicKey),
    RSA,
    false,
    ['encrypt']
  );
  const contentKey = await webCrypto.subtle.generateKey(AES, true, ['encrypt']);
  const iv = webCrypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await webCrypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    contentKey,
    new TextEncoder().encode(text)
  );
  const wrapped = await webCrypto.subtle.encrypt(
    { name: 'RSA-OAEP' },
    recipient,
    await webCrypto.subtle.exportKey('raw', contentKey)
  );
  return [
    VERSION,
    toBase64Url(wrapped),
    toBase64Url(iv),
    toBase64Url(ciphertext),
  ].join('.');
}

export async function open(
  webCrypto: WebCrypto,
  privateKey: CryptoKey,
  envelope: string
): Promise<string> {
  const [version, wrapped, iv, ciphertext, ...rest] = envelope
    .trim()
    .split('.');
  if (
    version !== VERSION ||
    wrapped === undefined ||
    iv === undefined ||
    ciphertext === undefined ||
    rest.length > 0
  )
    throw new Error('Not a sealed envelope');
  const raw = await webCrypto.subtle.decrypt(
    { name: 'RSA-OAEP' },
    privateKey,
    fromBase64Url(wrapped)
  );
  const contentKey = await webCrypto.subtle.importKey('raw', raw, AES, false, [
    'decrypt',
  ]);
  const plain = await webCrypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64Url(iv) },
    contentKey,
    fromBase64Url(ciphertext)
  );
  return new TextDecoder().decode(plain);
}

function toBase64Url(bytes: ArrayBuffer | Uint8Array): string {
  const view =
    bytes instanceof Uint8Array
      ? bytes
      : (() => {
          const byteLength = bytes.byteLength;
          assert.nonNegativeInteger(
            byteLength,
            'envelope buffer byteLength must be a non-negative integer'
          );
          return new Uint8Array(bytes, 0, byteLength);
        })();
  return Buffer.from(view).toString('base64url');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('Not base64url');
  const decoded = Buffer.from(text, 'base64url');
  const byteLength = decoded.length;
  assert.nonNegativeInteger(
    byteLength,
    'decoded envelope segment length must be a non-negative integer'
  );
  const buffer = new ArrayBuffer(byteLength);
  const bytes = new Uint8Array(buffer, 0, byteLength);
  bytes.set(decoded);
  return bytes;
}
