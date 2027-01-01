import { assert } from '@platform/assert-shared/singleton';
import { perStart } from '@platform/cache-shared/fresh-start';
import sql from '@platform/sql-shared/sql';
import { isUuid } from '@platform/uuid-shared/uuid';
import { requireRequestStore } from '@product/app-root-shared/request-scope';
import { ApiSecretName } from '@product/app-root-shared/secret-names';

export const ROOM_TICKET_LIFETIME_MS = 60_000;
const ROOM_TICKET_CLEANUP_INTERVAL_MS = 2 * ROOM_TICKET_LIFETIME_MS;
const MAX_ROOM_TICKET_LENGTH = 4096;
const ROOM_TICKET_PATTERN = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/;
const ROOM_TICKET_TRANSACTION_MODE = 'read-committed';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

type RoomTicketCleanupBucket = 'issued' | 'consumed';

const lastTicketCleanupMs = perStart(
  () => new Map<RoomTicketCleanupBucket, number>()
);

function shouldRunCleanup(
  bucket: RoomTicketCleanupBucket,
  nowMs: number
): boolean {
  const previous = lastTicketCleanupMs().get(bucket);
  return (
    previous === undefined ||
    nowMs < previous ||
    nowMs - previous >= ROOM_TICKET_CLEANUP_INTERVAL_MS
  );
}

type RoomTicketClaims = {
  readonly accountId: string;
  readonly topic: string;
  readonly jti: string;
  readonly expiresAtMs: number;
};

type RoomTicketIdentity = Pick<RoomTicketClaims, 'accountId'> & {
  readonly deviceId: string;
};

function encodeBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const bytes = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(bytes, (char) => char.charCodeAt(0));
}

async function roomTicketKey(): Promise<CryptoKey> {
  const { secretStore } = requireRequestStore();
  const secret = await secretStore.getRequired(ApiSecretName.authSecret);
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret.readSecretValue()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

function signedPayload(payload: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(`room-ticket:v1.${payload}`);
}

export async function mintRoomTicket({
  accountId,
  deviceId,
  topic,
}: RoomTicketIdentity & Pick<RoomTicketClaims, 'topic'>): Promise<string> {
  const { clock, createId, sqlClient } = requireRequestStore();
  const jti = createId();
  const nowMs = clock.now();
  const expiresAtMs = nowMs + ROOM_TICKET_LIFETIME_MS;
  const expiresAt = new Date(expiresAtMs).toISOString();
  const retainedThrough = new Date(
    nowMs - ROOM_TICKET_LIFETIME_MS
  ).toISOString();
  const payload = encodeBase64Url(
    encoder.encode(JSON.stringify({ accountId, topic, jti, expiresAtMs }))
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    await roomTicketKey(),
    signedPayload(payload)
  );
  assert.positiveInteger(
    signature.byteLength,
    'room ticket HMAC signature must be non-empty'
  );
  const shouldCleanup = shouldRunCleanup('issued', nowMs);
  await sqlClient.transaction(async (tx) => {
    const writes: Promise<unknown>[] = [];
    if (shouldCleanup) {
      writes.push(
        tx.run(sql`
          DELETE FROM auth_issued_room_tickets
          WHERE auth_issued_room_tickets.expires_at <= ${retainedThrough}
        `)
      );
    }
    writes.push(
      tx.run(sql`
        INSERT INTO auth_issued_room_tickets (id, device_id, expires_at)
        VALUES (${jti}, ${deviceId}, ${expiresAt})
      `)
    );
    await Promise.all(writes);
    if (shouldCleanup) lastTicketCleanupMs().set('issued', nowMs);
  }, ROOM_TICKET_TRANSACTION_MODE);
  return `${payload}.${encodeBase64Url(new Uint8Array(signature))}`;
}

function hasAccountId(
  claims: unknown
): claims is Pick<RoomTicketClaims, 'accountId'> {
  return (
    typeof claims === 'object' &&
    claims !== null &&
    'accountId' in claims &&
    typeof claims.accountId === 'string' &&
    claims.accountId.length > 0
  );
}

function validClaims(
  claims: unknown,
  topic: string,
  nowMs: number
): claims is RoomTicketClaims {
  return (
    hasAccountId(claims) &&
    'topic' in claims &&
    claims.topic === topic &&
    'jti' in claims &&
    typeof claims.jti === 'string' &&
    claims.jti.length > 0 &&
    'expiresAtMs' in claims &&
    typeof claims.expiresAtMs === 'number' &&
    Number.isFinite(claims.expiresAtMs) &&
    claims.expiresAtMs > nowMs
  );
}

async function consumeRoomTicket(
  claims: RoomTicketClaims,
  deviceId: string,
  nowMs: number
): Promise<boolean> {
  const { sqlClient } = requireRequestStore();
  const retainedThrough = new Date(
    nowMs - ROOM_TICKET_LIFETIME_MS
  ).toISOString();
  const expiresAt = new Date(claims.expiresAtMs).toISOString();
  const shouldCleanup = shouldRunCleanup('consumed', nowMs);
  return sqlClient.transaction(async (tx) => {
    const cleanup = shouldCleanup
      ? tx.run(sql`
          DELETE FROM auth_consumed_room_tickets
          WHERE auth_consumed_room_tickets.expires_at <= ${retainedThrough}
        `)
      : undefined;
    const insert = tx.query(sql<{ id: string }>`
      INSERT INTO auth_consumed_room_tickets (id, expires_at)
      SELECT ${claims.jti}, ${expiresAt}
      WHERE EXISTS (
        SELECT 1
        FROM auth_issued_room_tickets
        WHERE id = ${claims.jti}
          AND device_id = ${deviceId}
      )
      ON CONFLICT (id) DO NOTHING
      RETURNING id
    `);
    const [, inserted] = await Promise.all([cleanup, insert]);
    if (shouldCleanup) lastTicketCleanupMs().set('consumed', nowMs);
    return inserted.length === 1;
  }, ROOM_TICKET_TRANSACTION_MODE);
}

async function readSignedClaims(ticket: string): Promise<unknown> {
  if (ticket.length > MAX_ROOM_TICKET_LENGTH) return null;
  const [matched, payload, encodedSignature] =
    ROOM_TICKET_PATTERN.exec(ticket) ?? [];
  if (
    matched !== ticket ||
    payload === undefined ||
    encodedSignature === undefined
  )
    return null;
  const key = await roomTicketKey();
  try {
    const signature = decodeBase64Url(encodedSignature);
    if (encodeBase64Url(signature) !== encodedSignature) return null;
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      signature,
      signedPayload(payload)
    );
    if (!valid) return null;
    return JSON.parse(decoder.decode(decodeBase64Url(payload)));
  } catch {
    return null;
  }
}

export async function verifyRoomTicket(
  ticket: string,
  topic: string,
  deviceId: string | null
): Promise<RoomTicketIdentity | null> {
  if (!isUuid(deviceId)) return null;
  const claims = await readSignedClaims(ticket);
  const { clock } = requireRequestStore();
  const nowMs = clock.now();
  if (!validClaims(claims, topic, nowMs)) return null;
  if (!(await consumeRoomTicket(claims, deviceId, nowMs))) return null;
  return claims.expiresAtMs > clock.now()
    ? { accountId: claims.accountId, deviceId }
    : null;
}
