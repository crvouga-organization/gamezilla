import type { RoomModuleName } from '@platform/room-shared/types';
import { parseRoomModuleName } from '@platform/room-shared/types';
import type { StoredLogEntry } from './event-rows';
import {
  decodeHeldEntriesV2,
  encodeHeldEntriesV2,
  type HeldEntriesV2,
  isHeldEntriesV2,
} from './held-entries-codec';
import type { HibernatableWebSocket } from './types';
import type { HeldEntries } from './unsaved-tail';

export {
  decodeHeldEntriesV2,
  encodeHeldEntriesV2,
  type HeldEntriesV2,
  isHeldEntriesV2,
};

export type RoomSocketAttachment = {
  readonly connId: string;
  readonly identityRaw: string;
  readonly clientId: string;
  readonly moduleName: RoomModuleName;
  readonly schemaVersion?: string;
  readonly topic: string;
  readonly traceparent: string | null;
  readonly grants: readonly string[];
  readonly keepsEntries?: true;
  readonly entryLimit?: number;
  readonly connectedAt?: number;
  readonly held?: HeldEntries;
};

type RoomSocketAttachmentWrite = Omit<RoomSocketAttachment, 'held'> & {
  readonly held?: HeldEntries | HeldEntriesV2;
};

function isHibernatable(ws: WebSocket): ws is HibernatableWebSocket {
  return (
    'serializeAttachment' in ws &&
    'deserializeAttachment' in ws &&
    typeof ws.serializeAttachment === 'function' &&
    typeof ws.deserializeAttachment === 'function'
  );
}

function asHibernatable(ws: WebSocket): HibernatableWebSocket {
  if (!isHibernatable(ws)) {
    throw new Error('WebSocket does not support hibernatable attachments');
  }
  return ws;
}

function encodeHeld(held: HeldEntries | HeldEntriesV2 | undefined): {
  readonly held?: HeldEntriesV2;
} {
  if (held === undefined) return {};
  return {
    held: isHeldEntriesV2(held)
      ? held
      : { v: 2, bytes: encodeHeldEntriesV2(held) },
  };
}

export function writeRoomSocketAttachment(
  ws: WebSocket,
  attachment: RoomSocketAttachmentWrite
): void {
  const { held, ...rest } = attachment;
  asHibernatable(ws).serializeAttachment({ ...rest, ...encodeHeld(held) });
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function readNonEmptyString(
  raw: Record<string, unknown>,
  key: string
): string | null {
  const value = raw[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function resolveAttachmentClientId(
  raw: Record<string, unknown>,
  connId: string
): string {
  const clientIdRaw = raw['clientId'];
  return typeof clientIdRaw === 'string' && clientIdRaw.length > 0
    ? clientIdRaw
    : connId;
}

function readGrants(raw: Record<string, unknown>): readonly string[] {
  const grants = raw['grants'];
  if (!Array.isArray(grants)) return [];
  return grants.filter((g): g is string => typeof g === 'string');
}

function isHeldEntry(value: unknown): value is StoredLogEntry {
  return (
    isRecord(value) &&
    typeof value['seq'] === 'number' &&
    isRecord(value['event'])
  );
}

function readHeld(held: unknown): { readonly held?: HeldEntries } {
  if (isHeldEntriesV2(held)) {
    const decoded = decodeHeldEntriesV2(held.bytes);
    return decoded === null ? {} : { held: decoded };
  }
  if (!isRecord(held)) return {};
  const { after, entries } = held;
  if (typeof after !== 'number' || !Array.isArray(entries)) return {};
  return entries.every(isHeldEntry) ? { held: { after, entries } } : {};
}

export function readConnectedAt(raw: Record<string, unknown>): {
  readonly connectedAt?: number;
} {
  const value = raw['connectedAt'];
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? { connectedAt: value }
    : {};
}

function readAddress(
  raw: Record<string, unknown>
): Pick<
  RoomSocketAttachment,
  'connId' | 'identityRaw' | 'moduleName' | 'topic'
> | null {
  const connId = readNonEmptyString(raw, 'connId');
  const identityRaw = readNonEmptyString(raw, 'identityRaw');
  const topic = readNonEmptyString(raw, 'topic');
  const moduleName = parseRoomModuleName(
    readNonEmptyString(raw, 'moduleName') ?? ''
  );
  if (connId === null || identityRaw === null) return null;
  if (topic === null || moduleName === null) return null;
  return { connId, identityRaw, moduleName, topic };
}

function readHeader(
  raw: Record<string, unknown>
): Omit<RoomSocketAttachment, 'held'> | null {
  const address = readAddress(raw);
  const traceparent = raw['traceparent'];
  if (address === null) return null;
  if (traceparent !== null && typeof traceparent !== 'string') return null;
  const schemaVersion = readNonEmptyString(raw, 'schemaVersion');
  return {
    ...address,
    clientId: resolveAttachmentClientId(raw, address.connId),
    ...(schemaVersion === null ? {} : { schemaVersion }),
    traceparent,
    grants: readGrants(raw),
    ...(raw['keepsEntries'] === true ? { keepsEntries: true } : {}),
    ...(typeof raw['entryLimit'] === 'number'
      ? { entryLimit: raw['entryLimit'] }
      : {}),
    ...readConnectedAt(raw),
  };
}

export function readRoomSocketHeader(ws: WebSocket) {
  const raw = asHibernatable(ws).deserializeAttachment();
  if (!isRecord(raw)) return null;
  const note = readHeader(raw);
  return note === null ? null : { note, hasHeld: raw['held'] !== undefined };
}

export function readRoomSocketAttachment(
  ws: WebSocket
): RoomSocketAttachment | null {
  const raw = asHibernatable(ws).deserializeAttachment();
  if (!isRecord(raw)) return null;
  const note = readHeader(raw);
  return note === null ? null : { ...note, ...readHeld(raw['held']) };
}
