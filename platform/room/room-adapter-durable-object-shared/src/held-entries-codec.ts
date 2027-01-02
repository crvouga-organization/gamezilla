import { assert } from '@platform/assert-shared/singleton';
import {
  isNamespacedKeyword,
  type Keyword,
} from '@platform/keyword-shared/keyword';
import { isPlainRecord } from '@platform/message-shared/message';
import type { RoomActor } from '@platform/room-shared/types';
import { compactGeneratedId } from '@platform/uuid-shared/uuid';
import type { StoredLogEntry } from './event-rows';
import { compressHeldBytes, decompressHeldBytes } from './held-entries-lz4';
import type { HeldEntries } from './unsaved-tail';

const HELD_ENTRIES_V2_VERSION = 2 as const;
const MAX_SINGLE_ENTRY_CHARS = 12_000;
const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const BASE64URL_22_RE = /^[A-Za-z0-9_-]{22}$/;
const UUID_BYTE_LENGTH = 16;
const COMPACT_UUID_LENGTH = 22;
const ESCAPE_PREFIX = '~';
const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

export type HeldEntriesV2 = {
  readonly v: typeof HELD_ENTRIES_V2_VERSION;
  readonly bytes: Uint8Array;
};

type EncodedActor = readonly [id: string, clientId: string];
type EncodedEntry = readonly [
  dt: number | null,
  cid: string | null,
  actorIdx: number,
  evIdx: number,
  payload: unknown,
];
type DecodedHeader = {
  readonly after: number;
  readonly t0: number;
  readonly evTypes: readonly Keyword[];
  readonly actors: readonly RoomActor[];
};

export function isHeldEntriesV2(raw: unknown): raw is HeldEntriesV2 {
  return (
    isPlainRecord(raw) &&
    raw['v'] === HELD_ENTRIES_V2_VERSION &&
    raw['bytes'] instanceof Uint8Array
  );
}

function isSafeNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function formatUuidHex(binary: string): string {
  let hex = '';
  for (let i = 0; i < UUID_BYTE_LENGTH; i += 1) {
    hex += binary.charCodeAt(i).toString(16).padStart(2, '0');
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function decodeUuidV4(token: string): string | null {
  if (!BASE64URL_22_RE.test(token)) return null;
  const standard = `${token.replaceAll('-', '+').replaceAll('_', '/')}==`;
  let binary: string;
  try {
    binary = atob(standard);
  } catch {
    return null;
  }
  if (binary.length !== UUID_BYTE_LENGTH) return null;
  const uuid = formatUuidHex(binary);
  if (!UUID_V4_RE.test(uuid)) return null;
  return compactGeneratedId(uuid) === token ? uuid : null;
}

function encodeCid(cid: string | undefined): string | null {
  if (cid === undefined) return null;
  if (UUID_V4_RE.test(cid)) return compactGeneratedId(cid);
  if (cid.startsWith(ESCAPE_PREFIX) || cid.length === COMPACT_UUID_LENGTH) {
    return `${ESCAPE_PREFIX}${cid}`;
  }
  return cid;
}

function decodeCid(
  raw: unknown
): { readonly ok: true; readonly value: string | undefined } | null {
  if (raw === null) return { ok: true, value: undefined };
  if (typeof raw !== 'string') return null;
  if (raw.startsWith(ESCAPE_PREFIX)) {
    return { ok: true, value: raw.slice(ESCAPE_PREFIX.length) };
  }
  if (raw.length === COMPACT_UUID_LENGTH) {
    const uuid = decodeUuidV4(raw);
    return uuid === null ? null : { ok: true, value: uuid };
  }
  return { ok: true, value: raw };
}

function internIndex(
  table: Map<string, number>,
  key: string,
  onNew: () => void
): number {
  const existing = table.get(key);
  if (existing !== undefined) return existing;
  const next = table.size;
  table.set(key, next);
  onNew();
  return next;
}

function firstTimestamp(entries: readonly StoredLogEntry[]): number {
  for (const entry of entries) {
    if (typeof entry.ts === 'number') {
      assert.ok(Number.isFinite(entry.ts), 'held entry ts must be finite');
      return entry.ts;
    }
  }
  return 0;
}

function encodeTimestampDelta(
  ts: number | undefined,
  t0: number
): number | null {
  if (ts === undefined) return null;
  assert.ok(Number.isFinite(ts), 'held entry ts must be finite');
  const dt = ts - t0;
  assert.ok(t0 + dt === ts, 'held entry ts delta must be lossless');
  return dt;
}

function internActor(
  actor: RoomActor | undefined,
  actorIndex: Map<string, number>,
  actors: EncodedActor[]
): number {
  if (actor === undefined) return -1;
  const key = `${String(actor.id.length)}:${actor.id}:${actor.clientId}`;
  return internIndex(actorIndex, key, () => {
    actors.push([actor.id, actor.clientId]);
  });
}

export function encodeHeldEntriesV2(held: HeldEntries): Uint8Array {
  assert.nonNegativeInteger(
    held.after,
    'held entries after must be a non-negative safe integer'
  );
  const t0 = firstTimestamp(held.entries);
  const evTypes: string[] = [];
  const evIndex = new Map<string, number>();
  const actors: EncodedActor[] = [];
  const actorIndex = new Map<string, number>();
  let allEntriesBounded = true;
  const encoded: EncodedEntry[] = held.entries.map((entry, idx) => {
    assert.equals(
      entry.seq,
      held.after + idx + 1,
      'held entries must have contiguous seq values'
    );
    const evIdx = internIndex(evIndex, entry.event.type, () => {
      evTypes.push(entry.event.type);
    });
    const row: EncodedEntry = [
      encodeTimestampDelta(entry.ts, t0),
      encodeCid(entry._cid),
      internActor(entry.actor, actorIndex, actors),
      evIdx,
      entry.event.payload,
    ];
    if (
      allEntriesBounded &&
      JSON.stringify(row).length > MAX_SINGLE_ENTRY_CHARS
    )
      allEntriesBounded = false;
    return row;
  });
  const raw = utf8Encoder.encode(
    JSON.stringify([
      HELD_ENTRIES_V2_VERSION,
      held.after,
      t0,
      evTypes,
      actors,
      encoded,
    ])
  );
  return allEntriesBounded ? compressHeldBytes(raw, held.entries.length) : raw;
}

function decodeEvTypes(raw: unknown): readonly Keyword[] | null {
  if (!Array.isArray(raw)) return null;
  const out: Keyword[] = [];
  for (const item of raw) {
    if (!isNamespacedKeyword(item)) return null;
    out.push(item);
  }
  return out;
}

function decodeActors(raw: unknown): readonly RoomActor[] | null {
  if (!Array.isArray(raw)) return null;
  const out: RoomActor[] = [];
  for (const item of raw) {
    if (!Array.isArray(item) || item.length !== 2) return null;
    const [id, clientId] = item;
    if (typeof id !== 'string' || typeof clientId !== 'string') return null;
    out.push({ id, clientId });
  }
  return out;
}

function decodeHeader(frame: readonly unknown[]): DecodedHeader | null {
  const [version, after, t0, rawEvTypes, rawActors] = frame;
  if (version !== HELD_ENTRIES_V2_VERSION) return null;
  if (!isSafeNonNegativeInt(after)) return null;
  if (typeof t0 !== 'number' || !Number.isFinite(t0)) return null;
  const evTypes = decodeEvTypes(rawEvTypes);
  const actors = decodeActors(rawActors);
  if (evTypes === null || actors === null) return null;
  return { after, t0, evTypes, actors };
}

function decodeTimestamp(
  rawDt: unknown,
  t0: number
): { readonly value: number | undefined } | null {
  if (rawDt === null) return { value: undefined };
  if (typeof rawDt !== 'number' || !Number.isFinite(rawDt)) return null;
  const ts = t0 + rawDt;
  return Number.isFinite(ts) ? { value: ts } : null;
}

function decodeActorRef(
  rawActorIdx: unknown,
  actors: readonly RoomActor[]
): { readonly value: RoomActor | undefined } | null {
  if (rawActorIdx === -1) return { value: undefined };
  if (!isSafeNonNegativeInt(rawActorIdx)) return null;
  const actor = actors[rawActorIdx];
  return actor === undefined ? null : { value: actor };
}

function buildStoredEntry(parts: {
  readonly seq: number;
  readonly evType: Keyword;
  readonly payload: unknown;
  readonly actor: RoomActor | undefined;
  readonly ts: number | undefined;
  readonly cid: string | undefined;
}): StoredLogEntry {
  return {
    seq: parts.seq,
    event: { type: parts.evType, payload: parts.payload },
    ...(parts.actor === undefined ? {} : { actor: parts.actor }),
    ...(parts.ts === undefined ? {} : { ts: parts.ts }),
    ...(parts.cid === undefined ? {} : { _cid: parts.cid }),
  };
}

function decodeEventType(
  rawEvIdx: unknown,
  evTypes: readonly Keyword[]
): Keyword | null {
  if (!isSafeNonNegativeInt(rawEvIdx)) return null;
  return evTypes[rawEvIdx] ?? null;
}

function decodeEntry(
  raw: unknown,
  header: DecodedHeader,
  index: number
): StoredLogEntry | null {
  if (!Array.isArray(raw) || raw.length !== 5) return null;
  const [rawDt, rawCid, rawActorIdx, rawEvIdx, payload] = raw;
  const seq = header.after + index + 1;
  if (!Number.isSafeInteger(seq)) return null;
  const ts = decodeTimestamp(rawDt, header.t0);
  const cid = decodeCid(rawCid);
  const actor = decodeActorRef(rawActorIdx, header.actors);
  const evType = decodeEventType(rawEvIdx, header.evTypes);
  if (ts === null || cid === null || actor === null || evType === null) {
    return null;
  }
  return buildStoredEntry({
    seq,
    evType,
    payload,
    actor: actor.value,
    ts: ts.value,
    cid: cid.value,
  });
}

export function decodeHeldEntriesV2(bytes: Uint8Array): HeldEntries | null {
  const plain = decompressHeldBytes(bytes);
  if (plain === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(utf8Decoder.decode(plain));
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length !== 6) return null;
  const header = decodeHeader(parsed);
  const rawEntries = parsed[5];
  if (header === null || !Array.isArray(rawEntries)) return null;
  const entries: StoredLogEntry[] = [];
  for (let i = 0; i < rawEntries.length; i += 1) {
    const entry = decodeEntry(rawEntries[i], header, i);
    if (entry === null) return null;
    entries.push(entry);
  }
  return { after: header.after, entries };
}
