import { assert } from '@platform/assert-shared/singleton';
import type { RoomServiceReceipt } from '@platform/room-shared/room-service';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import { emitTamperRefusal } from '@platform/room-shared/types';
import { GAME_SIDES } from '@platform/turn-game-shared/game-rules';
import * as z from 'zod';
import {
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGameSchema,
  matchRoomTopic,
  SeedMatchRoom,
} from './match-room';
import { multiplayerPeople } from './multiplayer-roster';
import {
  type SeatControlChangedPayload,
  seatControlChangedSchema,
} from './simulation-execution';

export const MATCH_GRANT_LIFETIME_MS = 120_000;
export const MAX_MATCH_GRANT_LENGTH = 8_192;
export const MATCH_GRANT_HEADER = 'x-match-grant';
export const MATCH_GRANT_QUERY_PARAM = 'matchGrant';

const MATCH_GRANT_DOMAIN = 'match-grant:v1.';
const MATCH_GRANT_PATTERN = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/;
const HMAC_SHA256_BYTES = 32;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const matchGrantClaimsSchema = z
  .object({
    v: z.literal(1),
    matchId: z.string().min(1),
    topic: z.string().min(1),
    actorId: z.string().min(1),
    iat: z.number().int().nonnegative(),
    exp: z.number().int().positive(),
    game: matchRoomGameSchema,
    controls: z.array(seatControlChangedSchema).max(GAME_SIDES.length),
  })
  .strict();

export type MatchGrantClaims = z.infer<typeof matchGrantClaimsSchema>;

export type MatchGrantVerifyFailureReason =
  | 'missing_secret'
  | 'malformed'
  | 'invalid_signature'
  | 'invalid_payload'
  | 'expired'
  | 'topic_mismatch'
  | 'actor_mismatch'
  | 'not_seated'
  | 'not_opening'
  | 'invalid_controls';

export type MatchGrantVerifyResult =
  | { readonly ok: true; readonly claims: MatchGrantClaims }
  | {
      readonly ok: false;
      readonly reason: MatchGrantVerifyFailureReason;
    };

export type MatchGrantSeedServer = {
  readonly lastSeq: number;
  injectServiceCommand(message: {
    readonly id: string;
    readonly identity: string;
    readonly payload:
      | ReturnType<typeof MultiplayerGameChanged>
      | ReturnType<typeof SeedMatchRoom>;
    readonly isLast?: boolean;
    readonly mayBegin?: boolean;
  }): Promise<RoomServiceReceipt>;
};

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
  assert.inRange(
    binary.length,
    0,
    MAX_MATCH_GRANT_LENGTH,
    'match grant decoded length must be bounded'
  );
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function importMatchGrantKey(
  secret: string,
  usage: 'sign' | 'verify'
): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage]
  );
}

function signedMessage(payload: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(`${MATCH_GRANT_DOMAIN}${payload}`);
}

function rosterSet(game: MatchRoomGame): ReadonlySet<string> {
  return new Set(
    multiplayerPeople({
      white_id: game.white_id,
      black_id: game.black_id,
      red_id: game.red_id ?? null,
      blue_id: game.blue_id ?? null,
    })
  );
}

function validControlsForRoster(
  controls: readonly SeatControlChangedPayload[],
  roster: ReadonlySet<string>
): boolean {
  const seen = new Set<string>();
  for (const control of controls) {
    if (!roster.has(control.ownerId) || seen.has(control.ownerId)) return false;
    seen.add(control.ownerId);
  }
  return true;
}

export function matchGrantCommandId(matchId: string): string {
  assert.nonEmptyString(matchId, 'match grant matchId must be non-empty');
  return `match:${matchId}:initial`;
}

export function matchGrantSeedPayload(
  claims: Pick<MatchGrantClaims, 'game' | 'controls'>
) {
  return claims.controls.length === 0
    ? MultiplayerGameChanged(claims.game)
    : SeedMatchRoom({ game: claims.game, controls: [...claims.controls] });
}

export async function signMatchGrantToken(args: {
  readonly secret: string;
  readonly actorId: string;
  readonly game: MatchRoomGame;
  readonly controls: readonly SeatControlChangedPayload[];
  readonly nowMs: number;
  readonly ttlMs?: number;
}): Promise<string> {
  const secret = args.secret.trim();
  const ttlMs = args.ttlMs ?? MATCH_GRANT_LIFETIME_MS;
  assert.nonEmptyString(secret, 'match grant signing secret must be non-empty');
  assert.nonEmptyString(args.actorId, 'match grant actorId must be non-empty');
  assert.ok(
    Number.isSafeInteger(args.nowMs) && args.nowMs >= 0,
    'match grant nowMs must be a non-negative safe integer'
  );
  assert.ok(
    Number.isSafeInteger(ttlMs) &&
      ttlMs > 0 &&
      ttlMs <= MATCH_GRANT_LIFETIME_MS,
    'match grant ttlMs must be within allowed lifetime'
  );
  assert.ok(
    args.game.outcome === 'ongoing' && args.game.revision === 0,
    'match grant only signs ongoing opening matches'
  );
  const roster = rosterSet(args.game);
  assert.ok(
    roster.has(args.actorId),
    'match grant actorId must occupy a seat in the match'
  );
  assert.ok(
    validControlsForRoster(args.controls, roster),
    'match grant controls must be unique seated owners'
  );

  const claims: MatchGrantClaims = {
    v: 1,
    matchId: args.game.id,
    topic: matchRoomTopic(args.game.id),
    actorId: args.actorId,
    iat: args.nowMs,
    exp: args.nowMs + ttlMs,
    game: args.game,
    controls: [...args.controls],
  };
  const payload = encodeBase64Url(encoder.encode(JSON.stringify(claims)));
  const key = await importMatchGrantKey(secret, 'sign');
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    signedMessage(payload)
  );
  assert.equals(
    signature.byteLength,
    HMAC_SHA256_BYTES,
    'match grant HMAC-SHA256 signature must be 32 bytes'
  );
  const token = `${payload}.${encodeBase64Url(new Uint8Array(signature))}`;
  assert.ok(
    token.length <= MAX_MATCH_GRANT_LENGTH,
    'match grant token exceeded max length'
  );
  return token;
}

function validateMatchGrantClaims(
  claims: MatchGrantClaims,
  args: {
    readonly expectedTopic: string;
    readonly expectedActorId: string;
    readonly nowMs: number;
  }
): MatchGrantVerifyResult {
  if (
    claims.topic !== args.expectedTopic ||
    claims.topic !== matchRoomTopic(claims.matchId) ||
    claims.game.id !== claims.matchId
  ) {
    return { ok: false, reason: 'topic_mismatch' };
  }
  if (claims.actorId !== args.expectedActorId) {
    return { ok: false, reason: 'actor_mismatch' };
  }
  const roster = rosterSet(claims.game);
  if (!roster.has(args.expectedActorId)) {
    return { ok: false, reason: 'not_seated' };
  }
  if (claims.game.outcome !== 'ongoing' || claims.game.revision !== 0) {
    return { ok: false, reason: 'not_opening' };
  }
  if (!validControlsForRoster(claims.controls, roster)) {
    return { ok: false, reason: 'invalid_controls' };
  }
  if (
    claims.iat > claims.exp ||
    claims.exp - claims.iat > MATCH_GRANT_LIFETIME_MS ||
    claims.exp <= args.nowMs
  ) {
    return { ok: false, reason: 'expired' };
  }
  return { ok: true, claims };
}

export async function verifyMatchGrantToken(
  token: string,
  args: {
    readonly secret: string | undefined;
    readonly expectedTopic: string;
    readonly expectedActorId: string;
    readonly nowMs: number;
  }
): Promise<MatchGrantVerifyResult> {
  const secret = args.secret?.trim() ?? '';
  if (secret.length === 0) return { ok: false, reason: 'missing_secret' };
  if (token.length === 0 || token.length > MAX_MATCH_GRANT_LENGTH) {
    return { ok: false, reason: 'malformed' };
  }
  const [matched, payload, encodedSignature] =
    MATCH_GRANT_PATTERN.exec(token) ?? [];
  if (
    matched !== token ||
    payload === undefined ||
    encodedSignature === undefined
  ) {
    return { ok: false, reason: 'malformed' };
  }
  let signatureBytes: Uint8Array<ArrayBuffer>;
  try {
    signatureBytes = decodeBase64Url(encodedSignature);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (
    signatureBytes.byteLength !== HMAC_SHA256_BYTES ||
    encodeBase64Url(signatureBytes) !== encodedSignature
  ) {
    return { ok: false, reason: 'malformed' };
  }
  const key = await importMatchGrantKey(secret, 'verify');
  const validSig = await crypto.subtle.verify(
    'HMAC',
    key,
    signatureBytes,
    signedMessage(payload)
  );
  if (!validSig) return { ok: false, reason: 'invalid_signature' };

  let decoded: unknown;
  try {
    const payloadBytes = decodeBase64Url(payload);
    if (encodeBase64Url(payloadBytes) !== payload) {
      return { ok: false, reason: 'malformed' };
    }
    decoded = JSON.parse(decoder.decode(payloadBytes));
  } catch {
    return { ok: false, reason: 'invalid_payload' };
  }
  const parsed = matchGrantClaimsSchema.safeParse(decoded);
  if (!parsed.success) return { ok: false, reason: 'invalid_payload' };
  return validateMatchGrantClaims(parsed.data, args);
}

export async function verifyAndSeedMatchRoomGrant(args: {
  readonly token: string;
  readonly secret: string | undefined;
  readonly topic: string;
  readonly actorId: string;
  readonly nowMs: number;
  readonly server: MatchGrantSeedServer;
}): Promise<
  | { readonly ok: true; readonly seeded: boolean }
  | { readonly ok: false; readonly reason: MatchGrantVerifyFailureReason }
> {
  const verified = await verifyMatchGrantToken(args.token, {
    secret: args.secret,
    expectedTopic: args.topic,
    expectedActorId: args.actorId,
    nowMs: args.nowMs,
  });
  if (!verified.ok) {
    emitTamperRefusal({
      code: 'match_grant_refused',
      layer: 'matchmaking',
      reason: `refused match grant token (${verified.reason})`,
    });
    return verified;
  }
  if (args.server.lastSeq > 0) {
    return { ok: true, seeded: false };
  }
  const receipt = await args.server.injectServiceCommand({
    id: matchGrantCommandId(verified.claims.matchId),
    identity: ROOM_SERVICE_IDENTITY,
    payload: matchGrantSeedPayload(verified.claims),
    isLast: false,
    mayBegin: true,
  });
  return { ok: true, seeded: receipt.ok && receipt.isFirst === true };
}
