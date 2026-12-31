import { assert } from '@platform/assert-shared/singleton';

const MAX_BASE64URL_DECODE_BYTES = 1_048_576;
const BASE64URL_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const BASE64URL_LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < BASE64URL_ALPHABET.length; i++) {
  BASE64URL_LOOKUP[BASE64URL_ALPHABET.charCodeAt(i)] = i;
}

function encodeTriplet(bytes: Uint8Array, offset: number): string {
  const a = bytes[offset] ?? 0;
  const b = bytes[offset + 1] ?? 0;
  const c = bytes[offset + 2] ?? 0;
  const triplet = (a << 16) | (b << 8) | c;
  const first = BASE64URL_ALPHABET[(triplet >> 18) & 0x3f] ?? '';
  const second = BASE64URL_ALPHABET[(triplet >> 12) & 0x3f] ?? '';
  const third =
    offset + 1 < bytes.length
      ? (BASE64URL_ALPHABET[(triplet >> 6) & 0x3f] ?? '')
      : '';
  const fourth =
    offset + 2 < bytes.length ? (BASE64URL_ALPHABET[triplet & 0x3f] ?? '') : '';
  return first + second + third + fourth;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) out += encodeTriplet(bytes, i);
  return out;
}

function decodeBase64Char(char: string | undefined): number {
  if (char === undefined) return 0;
  const code = char.charCodeAt(0);
  if (code >= BASE64URL_LOOKUP.length) return -1;
  return BASE64URL_LOOKUP[code] ?? -1;
}

function decodeQuad(text: string, offset: number): readonly number[] | null {
  const v0 = decodeBase64Char(text[offset]);
  const v1 = decodeBase64Char(text[offset + 1]);
  const c2 = text[offset + 2];
  const c3 = text[offset + 3];
  const v2 = decodeBase64Char(c2);
  const v3 = decodeBase64Char(c3);
  if (Math.min(v0, v1, v2, v3) < 0) return null;
  if (c2 === undefined && (v1 & 0x0f) !== 0) return null;
  if (c3 === undefined && (v2 & 0x03) !== 0) return null;
  const out = [(v0 << 2) | (v1 >> 4)];
  if (c2 !== undefined) out.push(((v1 & 0x0f) << 4) | (v2 >> 2));
  if (c3 !== undefined) out.push(((v2 & 0x03) << 6) | v3);
  return out;
}

export function base64UrlDecode(text: string): Uint8Array | null {
  if (text.length === 0) return new Uint8Array(0);
  if (text.length % 4 === 1) return null;
  const byteLength = Math.floor((text.length * 3) / 4);
  assert.inRange(
    byteLength,
    0,
    MAX_BASE64URL_DECODE_BYTES,
    'base64url decoded length out of range'
  );
  const out = new Uint8Array(byteLength);
  let write = 0;
  for (let i = 0; i < text.length; i += 4) {
    const chunk = decodeQuad(text, i);
    if (chunk === null) return null;
    for (const byte of chunk) out[write++] = byte;
  }
  return out;
}
