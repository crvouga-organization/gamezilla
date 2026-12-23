import type { Message } from '@pkgs/message-shared-ts/message';
import type { RoomError, RoomState } from './types';
import { buildValueTree, defineOwnMember, type ValueTask } from './value-tree';

export type RoomServiceReceipt =
  | { readonly ok: true; readonly state: RoomState }
  | { readonly ok: false; readonly error: RoomError };

export type RoomAuthorityQueryOptions = {
  readonly limit?: number;
};

export type RoomServicePort = {
  read(topic: string): Promise<RoomState>;
  hasAuthority(topic: string): Promise<boolean>;
  onlineAuthorities?(
    topics: readonly string[],
    options?: RoomAuthorityQueryOptions
  ): Promise<ReadonlySet<string>>;
  setAvailability(topic: string, available: boolean): Promise<void>;
  send(
    topic: string,
    commandId: string,
    payload: Message
  ): Promise<RoomServiceReceipt>;
  disconnect(topic: string, identity: string | null): Promise<void>;
  sendAndDisconnect(
    topic: string,
    commandId: string,
    payload: Message,
    identity: string | null
  ): Promise<RoomServiceReceipt>;
  eraseIdentity(
    topic: string,
    identity: string,
    replacement: string
  ): Promise<void>;
};

export type RoomIdentityErasure = {
  readonly identity: string;
  readonly replacement: string;
};

export function eraseRoomIdentity<T>(
  value: T,
  erasure: RoomIdentityErasure
): T {
  if (erasure.identity.length === 0 || erasure.replacement.length === 0)
    throw new Error('empty identity erasure');
  const erased: unknown = buildValueTree(value, (task) =>
    expandErasure(task, erasure)
  );
  if (!hasSameShape(value, erased))
    throw new Error('identity erasure changed the shape of a value');
  return erased;
}

function hasSameShape<T>(original: T, erased: unknown): erased is T {
  return (
    typeof erased === typeof original &&
    Array.isArray(erased) === Array.isArray(original)
  );
}

function renameIdentity(text: string, erasure: RoomIdentityErasure): string {
  return text.split(erasure.identity).join(erasure.replacement);
}

function expandErasure(
  task: ValueTask,
  erasure: RoomIdentityErasure
): readonly ValueTask[] {
  const { source, place } = task;
  if (typeof source === 'string') {
    place(renameIdentity(source, erasure));
    return [];
  }
  if (source === null || typeof source !== 'object') {
    place(source);
    return [];
  }
  if (Array.isArray(source)) return expandErasedArray(source, place);
  if (isRecord(source)) return expandErasedRecord(source, place, erasure);
  place(source);
  return [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function expandErasedArray(
  entries: readonly unknown[],
  place: ValueTask['place']
): readonly ValueTask[] {
  const out = new Array<unknown>(entries.length);
  place(out);
  return entries.map((entry, index) => ({
    source: entry,
    place: (value: unknown) => {
      out[index] = value;
    },
  }));
}

function expandErasedRecord(
  record: Record<string, unknown>,
  place: ValueTask['place'],
  erasure: RoomIdentityErasure
): readonly ValueTask[] {
  const out: Record<string, unknown> = {};
  place(out);
  return Object.entries(record).map(([key, entry]) => ({
    source: entry,
    place: (placed: unknown) =>
      defineOwnMember(out, renameIdentity(key, erasure), placed),
  }));
}
