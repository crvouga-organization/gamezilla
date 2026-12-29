import { assert } from '@platform/assert-shared/singleton';

const SEAL_DOMAIN = 'room-do:unsaved:v1';
const SEAL = /^[A-Za-z0-9_-]{43}$/;
const HMAC_SHA256_BYTES = 32;
const encoder = new TextEncoder();

function encodeBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let at = 0; at < a.length; at += 1)
    diff |= a.charCodeAt(at) ^ b.charCodeAt(at);
  return diff === 0;
}

export async function sealOf(text: string, key: string): Promise<string> {
  assert.nonEmptyString(key, 'a seal needs the key of its room');
  const secret = await crypto.subtle.importKey(
    'raw',
    encoder.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = await crypto.subtle.sign(
    'HMAC',
    secret,
    encoder.encode(`${SEAL_DOMAIN}\n${text}`)
  );
  const bytes = HMAC_SHA256_BYTES;
  assert.inRange(mac.byteLength, bytes, bytes, 'a seal has 32 bytes');
  return encodeBase64Url(new Uint8Array(mac));
}

export async function isSealOf(
  text: string,
  seal: string,
  key: string
): Promise<boolean> {
  if (!SEAL.test(seal)) return false;
  return constantTimeEqual(await sealOf(text, key), seal);
}
