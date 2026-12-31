import { present } from '@platform/assert-shared/present';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { isNamespacedKeyword } from '@platform/keyword-shared/keyword';
import {
  isMessageEnvelope,
  isPlainRecord,
} from '@platform/message-shared/message';
import { MAX_PENDING_OUTBOUND_COMMANDS } from '@platform/room-shared/bounds';
import type {
  ClientRoomStorage,
  QueuedCommand,
} from '@platform/room-shared/core-storage';
import type { RoomEffectHandler } from '@platform/room-shared/handler';
import type { ClientTransport } from '@platform/room-shared/transport';
import {
  isSessionExpired,
  type RoomCommandPayload,
  type RoomEffect,
  type RoomError,
  type RoomEvent,
  type RoomModule,
  type RoomState,
} from '@platform/room-shared/types';
import {
  parseServerToClientWire,
  type ServerToClientWire,
} from '@platform/room-shared/wire';
import type { CreateId, Random } from '@platform/uuid-shared/create-id';
import type { RoomStatus } from './room-readable';

export type RoomStateActor =
  | string
  | {
      readonly name: string;
      readonly registry: string;
      readonly seat: () => RoomSeat;
    };

export type RoomClientConfig<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Identity,
> = {
  topic: string;
  stateActor?: RoomStateActor;
  module: RoomModule<S, C, E, Identity>;
  storage: ClientRoomStorage;
  transport: ClientTransport;
  identity: Identity;
  onClose?: () => void;
  onError?: (err: RoomError | Error) => void;
  clock: Clock;
  timers: Timers;
  createId: CreateId;
  random?: Random;
  effectHandlers?: readonly RoomEffectHandler[];
  prepareCommand?: (state: S, payload: C, status: RoomStatus) => C | null;
  prepareSignal?: (
    state: S,
    payload: RoomCommandPayload,
    status: RoomStatus
  ) => RoomCommandPayload | null;
};

export type RoomSeat = {
  readonly host: boolean;
  readonly clientId: string | null;
};
export type StateFrame = Extract<
  ServerToClientWire,
  { kind: 'committed' | 'welcome' | 'rejected' }
>;

export function stateFrame(frame: ServerToClientWire): frame is StateFrame {
  if (frame.kind !== 'rejected')
    return frame.kind === 'welcome' || frame.kind === 'committed';
  return (
    !isSessionExpired(frame.error) &&
    frame.commandId !== '__welcome__' &&
    !frame.commandId.startsWith('signal:')
  );
}

type Pending = string | { command: QueuedCommand; events: RoomEvent[] | null };
export type Work = {
  at: number;
  registry: string | null;
  seat: RoomSeat | null;
  identity: string;
  seed: RoomState | null;
  lastSeq: number;
  synced: boolean;
  hasSyncedState: boolean;
  queue: Pending[];
  frame: StateFrame;
};

export type Overlay = {
  display: RoomPatch;
  predictions: [string, RoomEvent[] | null][];
  effects: [string, readonly RoomEffect[]][];
};
export type Projection = {
  baseSeq: number;
  committed: RoomPatch;
  overlay: Overlay | 'local' | null;
  lastSeq: number;
  synced: boolean;
  hasSyncedState: boolean;
  appended: number;
  reset: boolean;
  ack: boolean;
  sync: boolean;
  flush: boolean;
  notify: boolean;
};

function messages(value: unknown) {
  return Array.isArray(value) && value.every(isMessageEnvelope);
}

function validPending(value: unknown) {
  if (typeof value === 'string') return true;
  if (!isPlainRecord(value)) return false;
  const q = value['command'];
  return (
    isPlainRecord(q) &&
    typeof q['id'] === 'string' &&
    Number.isFinite(q['ts']) &&
    isMessageEnvelope(q['payload']) &&
    (value['events'] === null || messages(value['events']))
  );
}

function validSeat(value: unknown) {
  return (
    isPlainRecord(value) &&
    typeof value['host'] === 'boolean' &&
    (value['clientId'] === null || typeof value['clientId'] === 'string')
  );
}

function validContext(value: Record<string, unknown>) {
  return (
    typeof value['identity'] === 'string' &&
    Number.isFinite(value['at']) &&
    (value['registry'] === null
      ? value['seat'] === null
      : typeof value['registry'] === 'string' && validSeat(value['seat']))
  );
}

function validCursor(value: Record<string, unknown>) {
  return (
    Number.isSafeInteger(value['lastSeq']) &&
    typeof value['synced'] === 'boolean' &&
    typeof value['hasSyncedState'] === 'boolean'
  );
}

export function validWork(value: unknown): value is Work {
  if (!isPlainRecord(value)) return false;
  const frame = parseServerToClientWire(value['frame']);
  return (
    frame !== null &&
    stateFrame(frame) &&
    validContext(value) &&
    validCursor(value) &&
    (value['seed'] === null || isPlainRecord(value['seed'])) &&
    Array.isArray(value['queue']) &&
    value['queue'].length <= MAX_PENDING_OUTBOUND_COMMANDS &&
    value['queue'].every(validPending)
  );
}

function pairs(value: unknown, nullable: boolean) {
  return (
    Array.isArray(value) &&
    value.length <= MAX_PENDING_OUTBOUND_COMMANDS &&
    value.every(
      (pair: unknown) =>
        Array.isArray(pair) &&
        pair.length === 2 &&
        typeof pair[0] === 'string' &&
        ((nullable && pair[1] === null) || messages(pair[1]))
    )
  );
}

function validOverlay(value: unknown) {
  return (
    value === 'local' ||
    value === null ||
    (isPlainRecord(value) &&
      validRoomPatch(value['display']) &&
      pairs(value['predictions'], true) &&
      pairs(value['effects'], false))
  );
}

export function validProjection(value: unknown): value is Projection {
  return (
    isPlainRecord(value) &&
    validCursor(value) &&
    Number.isSafeInteger(value['baseSeq']) &&
    Number.isSafeInteger(value['appended']) &&
    validRoomPatch(value['committed']) &&
    validOverlay(value['overlay']) &&
    ['reset', 'ack', 'sync', 'flush', 'notify'].every(
      (key) => typeof value[key] === 'boolean'
    )
  );
}

type Edit =
  | [remove: string[]]
  | [path: string[], value: unknown]
  | [path: string[], suffix: string | unknown[], prefix: number];
type RoomPatch = Edit[];
type Fields = Record<string, unknown>;
type Branch = { before: Fields; after: Fields; path: string[] };
const MAX_DEPTH = 6;

function record(value: unknown): value is Fields {
  return (
    isPlainRecord(value) && Object.getPrototypeOf(value) === Object.prototype
  );
}

function commonPrefix(before: readonly unknown[], after: readonly unknown[]) {
  const length = Math.min(before.length, after.length);
  for (let i = 0; i < length; i++) {
    if (
      !Object.is(before[i], after[i]) ||
      !Object.hasOwn(before, i) ||
      !Object.hasOwn(after, i)
    )
      return i;
  }
  return length;
}

function replacement(
  path: string[],
  before: unknown,
  after: unknown
): Edit | null {
  if (
    typeof before === 'string' &&
    typeof after === 'string' &&
    before.length > 32 &&
    after.startsWith(before)
  )
    return [path, after.slice(before.length), before.length];
  if (Array.isArray(before) && Array.isArray(after)) {
    const prefix = commonPrefix(before, after);
    if (prefix === after.length && prefix === before.length) return null;
    if (prefix > 0) return [path, after.slice(prefix), prefix];
  }
  return [path, after];
}

function diff(branch: Branch, edits: RoomPatch, children: Branch[]) {
  const { before, after, path } = branch;
  for (const key of Object.keys(before)) {
    if (!Object.hasOwn(after, key)) edits.push([[...path, key]]);
  }
  for (const [key, value] of Object.entries(after)) {
    const previous = before[key];
    if (Object.hasOwn(before, key) && Object.is(previous, value)) continue;
    const child = [...path, key];
    if (child.length < MAX_DEPTH && record(previous) && record(value))
      children.push({ before: previous, after: value, path: child });
    else {
      const edit = replacement(child, previous, value);
      if (edit) edits.push(edit);
    }
  }
}

export function roomPatch(before: RoomState, after: RoomState): RoomPatch {
  if (before === after) return [];
  const edits: RoomPatch = [];
  let level: Branch[] = [{ before, after, path: [] }];
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const children: Branch[] = [];
    for (const branch of level) diff(branch, edits, children);
    if (children.length === 0) break;
    level = children;
  }
  return edits;
}

function validPath(path: unknown) {
  return (
    Array.isArray(path) &&
    path.length <= MAX_DEPTH &&
    isNamespacedKeyword(path[0]) &&
    path.every((key: unknown) => typeof key === 'string')
  );
}

function validEdit(edit: unknown): edit is Edit {
  if (!Array.isArray(edit) || !validPath(edit[0])) return false;
  if (edit.length === 1 || edit.length === 2) return true;
  const [, suffix, prefix] = edit;
  return (
    edit.length === 3 &&
    typeof prefix === 'number' &&
    Number.isSafeInteger(prefix) &&
    prefix > 0 &&
    (typeof suffix === 'string' || Array.isArray(suffix))
  );
}

export function validRoomPatch(value: unknown): value is RoomPatch {
  return Array.isArray(value) && value.every(validEdit);
}

function write(target: Fields, key: string, value: unknown) {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function change(target: Fields, key: string, edit: Edit) {
  if (edit.length === 1) {
    if (!Object.hasOwn(target, key)) throw new Error('Missing room field');
    Reflect.deleteProperty(target, key);
    return;
  }
  if (edit.length === 2) return write(target, key, edit[1]);
  const [, suffix, prefix] = edit;
  const previous = target[key];
  if (
    typeof previous === 'string' &&
    typeof suffix === 'string' &&
    prefix === previous.length
  )
    return write(target, key, previous + suffix);
  if (
    Array.isArray(previous) &&
    Array.isArray(suffix) &&
    prefix <= previous.length
  )
    return write(target, key, previous.slice(0, prefix).concat(suffix));
  throw new Error('Mismatched room prefix');
}

export function patchRoom(before: RoomState, edits: RoomPatch): RoomState {
  if (edits.length === 0) return before;
  const next = { ...before };
  const copies = new Set<Fields>();
  for (const edit of edits) {
    const path = edit[0];
    let target: Fields = next;
    for (const key of path.slice(0, -1)) {
      const current = target[key];
      if (!Object.hasOwn(target, key) || !record(current))
        throw new Error('Missing room branch');
      const child = copies.has(current) ? current : { ...current };
      if (child !== current) {
        copies.add(child);
        write(target, key, child);
      }
      target = child;
    }
    change(target, present(path.at(-1), 'room field'), edit);
  }
  return next;
}
