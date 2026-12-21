import { assert } from '@pkgs/assert-root-shared-ts/singleton';

const RECEIPT_DOMAIN = 'room-do:move-receipt:v1';
const BASE64URL_SIGNATURE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const HMAC_SHA256_BYTES = 32;
const encoder = new TextEncoder();

export type MoveReceiptPayload = {
  readonly gameId: string;
  readonly revision: number;
  readonly seq: number;
  readonly fen: string;
  readonly pgn: string;
  readonly turn: string;
  readonly outcome: string;
  readonly whiteMs?: number | null;
  readonly blackMs?: number | null;
  readonly redMs?: number | null;
  readonly blueMs?: number | null;
  readonly clockAtMs?: number | null;
};

export type SignedMoveReceipt = {
  readonly payload: MoveReceiptPayload;
  readonly signature: string;
};

type MoveReceiptSecret = string | Uint8Array | CryptoKey;

function canonicalReceiptBytes(
  payload: MoveReceiptPayload
): Uint8Array<ArrayBuffer> {
  const canonical = JSON.stringify([
    RECEIPT_DOMAIN,
    payload.gameId,
    payload.revision,
    payload.seq,
    payload.fen,
    payload.pgn,
    payload.turn,
    payload.outcome,
    payload.whiteMs ?? null,
    payload.blackMs ?? null,
    payload.redMs ?? null,
    payload.blueMs ?? null,
    payload.clockAtMs ?? null,
  ]);
  return encoder.encode(canonical);
}

function encodeBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

function decodeBase64Url(value: string): Uint8Array | null {
  if (!BASE64URL_SIGNATURE_PATTERN.test(value)) return null;
  try {
    const raw = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0));
    return encodeBase64Url(bytes) === value ? bytes : null;
  } catch {
    return null;
  }
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

function importHmacKey(secret: MoveReceiptSecret): Promise<CryptoKey> {
  return new Promise<CryptoKey>((resolve) => {
    if (secret instanceof CryptoKey) {
      resolve(secret);
      return;
    }
    const raw =
      typeof secret === 'string'
        ? encoder.encode(secret)
        : secret.slice(0, secret.byteLength);
    assert.nonEmptyArray(
      Array.from(raw),
      'move receipt HMAC key must be non-empty'
    );
    resolve(
      crypto.subtle.importKey(
        'raw',
        raw,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign', 'verify']
      )
    );
  });
}

export async function signMoveReceipt(
  payload: MoveReceiptPayload,
  secret: MoveReceiptSecret
): Promise<SignedMoveReceipt> {
  const key = await importHmacKey(secret);
  const mac = await crypto.subtle.sign(
    'HMAC',
    key,
    canonicalReceiptBytes(payload)
  );
  assert.equals(
    mac.byteLength,
    HMAC_SHA256_BYTES,
    'HMAC-SHA256 signature must be 32 bytes'
  );
  return {
    payload,
    signature: encodeBase64Url(new Uint8Array(mac, 0, mac.byteLength)),
  };
}

export async function verifyMoveReceipt(
  receipt: SignedMoveReceipt,
  secret: MoveReceiptSecret
): Promise<boolean> {
  const provided = decodeBase64Url(receipt.signature);
  if (provided === null || provided.length !== HMAC_SHA256_BYTES) return false;
  const key = await importHmacKey(secret);
  const mac = await crypto.subtle.sign(
    'HMAC',
    key,
    canonicalReceiptBytes(receipt.payload)
  );
  assert.equals(
    mac.byteLength,
    HMAC_SHA256_BYTES,
    'HMAC-SHA256 signature must be 32 bytes'
  );
  const expected = new Uint8Array(mac, 0, mac.byteLength);
  return constantTimeEqual(provided, expected);
}
