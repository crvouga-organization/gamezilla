import { isNamespacedKeyword } from '@platform/keyword-shared/keyword';
import { isMessageEnvelope } from '@platform/message-shared/message';
import { MAX_COMMAND_WAIT_MS, MAX_COMMANDS_PER_FRAME } from './bounds';
import type {
  LogEntry,
  RoomActor,
  RoomCommandPayload,
  RoomError,
} from './types';
import { ROOM_ERROR_TYPE, ROOM_ERROR_TYPES } from './types';
import {
  MAX_UNSAVED_READ_ENTRIES,
  parseReturnedEntries,
  parseUnsaved,
  type ReturnedEntries,
  type Unsaved,
} from './unsaved';

export const WIRE_VERSION = 1 as const;

export const MAX_WIRE_ID_LENGTH = 128;

const CLIENT_COMMAND_ID = /^[A-Za-z0-9_-]+$/;
const SIGNAL_ID_PREFIX = 'signal:';

export function isClientCommandId(id: string): boolean {
  return id.length <= MAX_WIRE_ID_LENGTH && CLIENT_COMMAND_ID.test(id);
}

function isClientSignalId(id: string): boolean {
  if (id.length > MAX_WIRE_ID_LENGTH) return false;
  const body = id.startsWith(SIGNAL_ID_PREFIX)
    ? id.slice(SIGNAL_ID_PREFIX.length)
    : id;
  return body.length > 0 && isClientCommandId(body);
}

export const ROOM_WIRE_KIND = {
  command: 'command',
  commands: 'commands',
  sync: 'sync',
  ping: 'ping',
  pong: 'pong',
  welcome: 'welcome',
  committed: 'committed',
  rejected: 'rejected',
  roster: 'roster',
  signal: 'signal',
} as const;

export type WireCommand = {
  readonly id: string;
  readonly ts: number;
  readonly payload: unknown;
  readonly waitedMs?: number;
};

type CommittedCommand = {
  readonly id: string;
  readonly events: number;
};

export type ClientToServerWire =
  | {
      v: typeof WIRE_VERSION;
      kind: typeof ROOM_WIRE_KIND.signal;
      id: string;
      ts: number;
      payload: RoomCommandPayload;
    }
  | {
      v: typeof WIRE_VERSION;
      kind: typeof ROOM_WIRE_KIND.command;
      id: string;
      ts: number;
      payload: unknown;
      waitedMs?: number;
    }
  | {
      v: typeof WIRE_VERSION;
      kind: typeof ROOM_WIRE_KIND.commands;
      commands: readonly WireCommand[];
    }
  | {
      v: typeof WIRE_VERSION;
      kind: typeof ROOM_WIRE_KIND.sync;
      fromSeq: number;
      keepsEntries?: true;
      entryLimit?: typeof MAX_UNSAVED_READ_ENTRIES;
      returns?: ReturnedEntries;
    }
  | {
      v: typeof WIRE_VERSION;
      kind: typeof ROOM_WIRE_KIND.ping;
    };

export type SyncFrame = Extract<ClientToServerWire, { kind: 'sync' }>;

export type ServerToClientWire =
  | {
      v: typeof WIRE_VERSION;
      kind: typeof ROOM_WIRE_KIND.signal;
      payload: RoomCommandPayload;
    }
  | {
      v: typeof WIRE_VERSION;
      kind: typeof ROOM_WIRE_KIND.welcome;
      fromSeq: number;
      lastSeq: number;
      entries: LogEntry[];
      commandsPerFrame?: number;
      unsaved?: Unsaved;
    }
  | {
      v: typeof WIRE_VERSION;
      kind: typeof ROOM_WIRE_KIND.committed;
      commandId?: string;
      commands?: readonly CommittedCommand[];
      entries: LogEntry[];
      unsaved?: Unsaved;
    }
  | {
      v: typeof WIRE_VERSION;
      kind: typeof ROOM_WIRE_KIND.rejected;
      commandId: string;
      error: RoomError;
    }
  | {
      v: typeof WIRE_VERSION;
      kind: typeof ROOM_WIRE_KIND.pong;
    }
  | {
      v: typeof WIRE_VERSION;
      kind: typeof ROOM_WIRE_KIND.roster;
      clients: readonly RoomActor[];
    };

export const PING_FRAME_TEXT = JSON.stringify({
  v: WIRE_VERSION,
  kind: ROOM_WIRE_KIND.ping,
});
export const PONG_FRAME_TEXT = JSON.stringify({
  v: WIRE_VERSION,
  kind: ROOM_WIRE_KIND.pong,
});

export function isRealtimeClientFrame(raw: unknown): boolean {
  return (
    isRecord(raw) &&
    raw['v'] === WIRE_VERSION &&
    (raw['kind'] === ROOM_WIRE_KIND.signal ||
      raw['kind'] === ROOM_WIRE_KIND.ping)
  );
}

const PING_FRAME: ClientToServerWire = Object.freeze({
  v: WIRE_VERSION,
  kind: ROOM_WIRE_KIND.ping,
});
const PONG_FRAME: ServerToClientWire = Object.freeze({
  v: WIRE_VERSION,
  kind: ROOM_WIRE_KIND.pong,
});

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isSafeNonNegativeInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}

function isRoomErrorWire(value: unknown): value is RoomError {
  if (!isRecord(value)) return false;
  const t = value['type'];
  if (typeof t !== 'string') return false;
  if (!isNamespacedKeyword(t)) return false;
  if (!ROOM_ERROR_TYPES.has(t)) return false;
  if (value['code'] !== undefined && typeof value['code'] !== 'string')
    return false;
  if (t === ROOM_ERROR_TYPE.rateLimited) return true;
  const reason = value['reason'];
  if (reason === undefined) return t === ROOM_ERROR_TYPE.internal;
  return typeof reason === 'string';
}

function isRoomActorWire(value: unknown): value is RoomActor {
  return (
    isRecord(value) &&
    isNonEmptyString(value['id']) &&
    isNonEmptyString(value['clientId'])
  );
}

function isLogEntryWire(value: unknown): value is LogEntry {
  if (!isRecord(value)) return false;
  const seq = value['seq'];
  if (!isSafeNonNegativeInt(seq)) return false;
  if (!isMessageEnvelope(value['event'])) return false;
  const actor = value['actor'];
  if (actor !== undefined && !isRoomActorWire(actor)) return false;
  const ts = value['ts'];
  return ts === undefined || isFiniteNumber(ts);
}

function parseClientSync(
  raw: Record<string, unknown>
): ClientToServerWire | null {
  const fromSeq = raw['fromSeq'];
  if (!isSafeNonNegativeInt(fromSeq)) return null;
  const returns = parseReturnedEntries(raw['returns'], isLogEntryWire);
  return {
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.sync,
    fromSeq,
    ...(raw['keepsEntries'] === true ? { keepsEntries: true } : {}),
    ...(raw['keepsEntries'] === true &&
    raw['entryLimit'] === MAX_UNSAVED_READ_ENTRIES
      ? { entryLimit: MAX_UNSAVED_READ_ENTRIES }
      : {}),
    ...(returns === null ? {} : { returns }),
  };
}

function parseCommandEnvelope(
  raw: Record<string, unknown>
): WireCommand | null {
  const id = raw['id'];
  const ts = raw['ts'];
  if (!isNonEmptyString(id) || !isFiniteNumber(ts)) return null;
  if (!('payload' in raw)) return null;
  const waitedMs = raw['waitedMs'];
  return {
    id,
    ts,
    payload: raw['payload'],
    ...(isCount(waitedMs)
      ? { waitedMs: Math.min(waitedMs, MAX_COMMAND_WAIT_MS) }
      : {}),
  };
}

function parseClientCommand(
  raw: Record<string, unknown>
): ClientToServerWire | null {
  const envelope = parseCommandEnvelope(raw);
  if (envelope === null || !isClientCommandId(envelope.id)) return null;
  return { v: WIRE_VERSION, kind: ROOM_WIRE_KIND.command, ...envelope };
}

function parseClientCommands(
  raw: Record<string, unknown>
): ClientToServerWire | null {
  const listed = raw['commands'];
  if (!Array.isArray(listed) || listed.length > MAX_COMMANDS_PER_FRAME)
    return null;
  const commands = new Map<string, WireCommand>();
  for (const item of listed) {
    const command = isRecord(item) ? parseCommandEnvelope(item) : null;
    if (command === null || !isClientCommandId(command.id)) return null;
    commands.set(command.id, command);
  }
  if (commands.size === 0 || commands.size !== listed.length) return null;
  return {
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.commands,
    commands: [...commands.values()],
  };
}

function parseClientSignal(
  raw: Record<string, unknown>
): ClientToServerWire | null {
  const envelope = parseCommandEnvelope(raw);
  if (envelope === null || !isClientSignalId(envelope.id)) return null;
  if (!isMessageEnvelope(envelope.payload)) return null;
  return {
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.signal,
    id: envelope.id,
    ts: envelope.ts,
    payload: envelope.payload,
  };
}

export function parseClientToServerWire(
  raw: unknown
): ClientToServerWire | null {
  if (!isRecord(raw) || raw['v'] !== WIRE_VERSION) return null;
  switch (raw['kind']) {
    case ROOM_WIRE_KIND.ping:
      return PING_FRAME;
    case ROOM_WIRE_KIND.sync:
      return parseClientSync(raw);
    case ROOM_WIRE_KIND.command:
      return parseClientCommand(raw);
    case ROOM_WIRE_KIND.commands:
      return parseClientCommands(raw);
    case ROOM_WIRE_KIND.signal:
      return parseClientSignal(raw);
    default:
      return null;
  }
}

function parseWireArray<T>(
  raw: unknown,
  isItem: (value: unknown) => value is T
): T[] | null {
  if (!Array.isArray(raw)) return null;
  const items: T[] = [];
  for (const item of raw) {
    if (!isItem(item)) return null;
    items.push(item);
  }
  return items;
}

function parseWelcomeWire(
  raw: Record<string, unknown>
): ServerToClientWire | null {
  const fromSeq = raw['fromSeq'];
  const lastSeq = raw['lastSeq'];
  if (!isSafeNonNegativeInt(fromSeq) || !isSafeNonNegativeInt(lastSeq))
    return null;
  const entries = parseWireArray(raw['entries'], isLogEntryWire);
  if (entries === null) return null;
  const perFrame = raw['commandsPerFrame'];
  return {
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.welcome,
    fromSeq,
    lastSeq,
    entries,
    ...(isCount(perFrame) ? { commandsPerFrame: perFrame } : {}),
    ...unsavedIn(raw),
  };
}

function unsavedIn(raw: Record<string, unknown>): { unsaved?: Unsaved } {
  const unsaved = parseUnsaved(raw['unsaved']);
  return unsaved === null ? {} : { unsaved };
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isCommittedCommand(value: unknown): value is CommittedCommand {
  if (!isRecord(value) || !isNonEmptyString(value['id'])) return false;
  const events = value['events'];
  return events === 0 || isCount(events);
}

function parseCommittedCommands(
  raw: unknown,
  entries: readonly LogEntry[]
): readonly CommittedCommand[] | null {
  const commands = parseWireArray(raw, isCommittedCommand);
  if (commands === null) return null;
  const events = commands.reduce((sum, command) => sum + command.events, 0);
  return events === entries.length ? commands : null;
}

function parseCommittedWire(
  raw: Record<string, unknown>
): ServerToClientWire | null {
  const entries = parseWireArray(raw['entries'], isLogEntryWire);
  if (entries === null) return null;
  const commandId = raw['commandId'];
  if (commandId !== undefined && typeof commandId !== 'string') return null;
  if (isNonEmptyString(commandId)) {
    return {
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.committed,
      commandId,
      entries,
      ...unsavedIn(raw),
    };
  }
  const committed = {
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.committed,
    entries,
    ...unsavedIn(raw),
  } as const;
  if (raw['commands'] === undefined) return committed;
  const commands = parseCommittedCommands(raw['commands'], entries);
  return commands === null ? null : { ...committed, commands };
}

function parseRejectedWire(
  raw: Record<string, unknown>
): ServerToClientWire | null {
  const commandId = raw['commandId'];
  const error = raw['error'];
  if (!isNonEmptyString(commandId) || !isRoomErrorWire(error)) return null;
  return { v: WIRE_VERSION, kind: ROOM_WIRE_KIND.rejected, commandId, error };
}

function parseRosterWire(
  raw: Record<string, unknown>
): ServerToClientWire | null {
  const clients = parseWireArray(raw['clients'], isRoomActorWire);
  if (clients === null) return null;
  return {
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.roster,
    clients,
  };
}

export function parseServerToClientWire(
  raw: unknown
): ServerToClientWire | null {
  if (!isRecord(raw) || raw['v'] !== WIRE_VERSION) return null;
  switch (raw['kind']) {
    case ROOM_WIRE_KIND.pong:
      return PONG_FRAME;
    case ROOM_WIRE_KIND.welcome:
      return parseWelcomeWire(raw);
    case ROOM_WIRE_KIND.committed:
      return parseCommittedWire(raw);
    case ROOM_WIRE_KIND.rejected:
      return parseRejectedWire(raw);
    case ROOM_WIRE_KIND.roster:
      return parseRosterWire(raw);
    case ROOM_WIRE_KIND.signal:
      return isMessageEnvelope(raw['payload'])
        ? {
            v: WIRE_VERSION,
            kind: ROOM_WIRE_KIND.signal,
            payload: raw['payload'],
          }
        : null;
    default:
      return null;
  }
}

const encodedFrames = new WeakMap<object, string>();

export function encodeServerFrame(frame: unknown): string {
  if (typeof frame !== 'object' || frame === null) return JSON.stringify(frame);
  const cached = encodedFrames.get(frame);
  if (cached !== undefined) return cached;
  const text = JSON.stringify(frame);
  encodedFrames.set(frame, text);
  return text;
}
