import { present } from '@platform/assert-shared/present';

type Bytes = Uint8Array<ArrayBuffer>;

const TEXT = new TextEncoder();
const LARGEST_SCALAR =
  0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632550n;
const SCALAR_BYTES = 32;
const SPARE_BYTES = 16;
const UNCOMPRESSED_POINT = 4;
const PRIVATE_KEY_HEADER = 'MEECAQAwEwYHKoZIzj0CAQYIKoZIzj0DAQcEJzAlAgEBBCA';

const USES = {
  ECDH: ['deriveBits'],
  ECDSA: ['sign'],
} as const;

export type PushKey = {
  readonly privateKey: CryptoKey;
  readonly publicKey: Bytes;
};

export function bytesOf(text: string): Bytes {
  return TEXT.encode(text);
}

export function encoded(bytes: Uint8Array): string {
  return bytes.toBase64({ alphabet: 'base64url', omitPadding: true });
}

export function decoded(text: string): Bytes {
  return Uint8Array.fromBase64(text, { alphabet: 'base64url' });
}

export function joined(...parts: readonly Uint8Array[]): Bytes {
  return Uint8Array.from(parts.flatMap((part) => [...part]));
}

export async function derived(
  secret: Bytes,
  from: { readonly salt: Bytes; readonly info: Bytes; readonly bytes: number }
): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: from.salt, info: from.info },
    key,
    from.bytes * 8
  );
  return new Uint8Array(bits, 0, from.bytes);
}

function scalarOf(wide: Bytes): Bytes {
  const scalar = (BigInt(`0x${wide.toHex()}`) % LARGEST_SCALAR) + 1n;
  return Uint8Array.fromHex(
    scalar.toString(16).padStart(SCALAR_BYTES * 2, '0')
  );
}

export async function derivedPushKey(
  secret: string,
  purpose: string,
  use: keyof typeof USES
): Promise<PushKey> {
  const wide = await derived(bytesOf(secret), {
    salt: new Uint8Array(SCALAR_BYTES),
    info: bytesOf(purpose),
    bytes: SCALAR_BYTES + SPARE_BYTES,
  });
  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    joined(decoded(PRIVATE_KEY_HEADER), scalarOf(wide)),
    { name: use, namedCurve: 'P-256' },
    true,
    USES[use]
  );
  const { x, y } = await crypto.subtle.exportKey('jwk', privateKey);
  return {
    privateKey,
    publicKey: joined(
      Uint8Array.of(UNCOMPRESSED_POINT),
      decoded(present(x, 'the first half of a public key')),
      decoded(present(y, 'the second half of a public key'))
    ),
  };
}
