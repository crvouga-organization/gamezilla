import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { MAX_CLIENT_FRAME_BYTES } from '@platform/room-shared/bounds';
import { cacheWasInvalidated } from '@platform/room-shared/cache-invalidation';
import type { ClientRoomStorage } from '@platform/room-shared/core-storage';
import type { ClientTransport } from '@platform/room-shared/transport';
import type {
  LogEntry,
  RoomCommandPayload,
  RoomError,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';
import { isSessionExpired } from '@platform/room-shared/types';
import {
  MAX_UNSAVED_READ_ENTRIES,
  returnedEntries,
} from '@platform/room-shared/unsaved';
import {
  type ClientToServerWire,
  ROOM_WIRE_KIND,
  type ServerToClientWire,
  WIRE_VERSION,
  type WireCommand,
} from '@platform/room-shared/wire';
import type { ClientCore } from './room-client-core';
import {
  appendCommitted,
  dropQueued,
  noteUnsaved,
  rebase,
  resetCommitted,
  tryFastAck,
} from './room-client-core';
import type { RoomClientPersist } from './room-client-persist';
import type { Receipts } from './room-receipt';

export type WireEnv<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Identity,
> = {
  readonly core: ClientCore<S, C, E, Identity>;
  readonly receipts: Receipts;
  readonly persist: RoomClientPersist;
  readonly sendSync: () => void;
  readonly flushOutbound: () => void;
  readonly readmit: () => boolean;
  readonly reportError: (err: RoomError | Error) => void;
  readonly notify: () => void;
};

type AnyWireEnv = WireEnv<RoomState, RoomCommandPayload, RoomEvent, unknown>;
export type StateEnv = Pick<
  AnyWireEnv,
  'core' | 'sendSync' | 'notify' | 'flushOutbound'
> & {
  readonly reconcile?: () => void;
  readonly receipts: Pick<Receipts, 'end' | 'commit'>;
  readonly persist: Pick<
    RoomClientPersist,
    'queueChanged' | 'appendCommitted' | 'resetCommitted'
  >;
};
type Welcome = Extract<
  ServerToClientWire,
  { kind: typeof ROOM_WIRE_KIND.welcome }
>;
type Committed = Extract<
  ServerToClientWire,
  { kind: typeof ROOM_WIRE_KIND.committed }
>;
type Rejected = Extract<
  ServerToClientWire,
  { kind: typeof ROOM_WIRE_KIND.rejected }
>;

function reconcile(env: StateEnv): void {
  if (env.reconcile) env.reconcile();
  else rebase(env.core);
}

function resetToEmpty(env: StateEnv): void {
  resetCommitted(env.core);
  env.persist.resetCommitted();
  reconcile(env);
  env.notify();
}

function invalidateCache(env: StateEnv): void {
  env.receipts.end('invalidated');
  env.core.queue = [];
  env.core.playedUnsaved = [];
  env.persist.queueChanged();
  resetToEmpty(env);
  env.sendSync();
}

function unseenEntries(
  entries: readonly LogEntry[],
  lastSeq: number
): LogEntry[] {
  const out: LogEntry[] = [];
  for (let i = 0; i < entries.length; i++) {
    const e = present(entries[i], 'entries[i]');
    if (e.seq > lastSeq) out.push(e);
  }
  return out;
}

type WelcomeDisposition =
  | 'reset'
  | 'redundant'
  | 'behind-without-entries'
  | 'append';

function isRedundantWelcome(msg: Welcome, lastSeq: number): boolean {
  return (
    msg.fromSeq < lastSeq &&
    msg.entries.length > 0 &&
    (msg.entries.at(-1)?.seq ?? 0) <= lastSeq
  );
}

function contiguous(entries: readonly LogEntry[], lastSeq: number): boolean {
  for (let i = 0; i < entries.length; i++) {
    const entry = present(entries[i], 'room log entry');
    if (entry.seq !== lastSeq + i + 1) return false;
  }
  return true;
}

function welcomeDisposition(
  msg: Welcome,
  lastSeq: number,
  suffix: readonly LogEntry[]
): WelcomeDisposition {
  const suffixContiguous = contiguous(suffix, lastSeq);
  if (msg.lastSeq < lastSeq || !suffixContiguous) return 'reset';
  if (suffix.length > 0 || msg.lastSeq <= lastSeq) return 'append';
  if (isRedundantWelcome(msg, lastSeq)) return 'redundant';
  return 'behind-without-entries';
}

function applyBehindWelcome(env: StateEnv, msg: Welcome): void {
  const core = env.core;
  if (msg.fromSeq === 0 && core.lastSeq === 0) {
    assert.ok(false, 'welcome lastSeq must match last applied entry seq', {
      lastSeq: core.lastSeq,
      msgLastSeq: msg.lastSeq,
    });
  }
  if (core.lastSeq !== 0) resetToEmpty(env);
  env.sendSync();
}

export function keepEntries(
  { core, persist }: Pick<StateEnv, 'core' | 'persist'>,
  frame: Welcome | Committed,
  entries: readonly LogEntry[]
): void {
  if (entries.length === 0) return;
  if (noteUnsaved(core, frame.unsaved ?? null).isAnySavedNow)
    persist.queueChanged();
  persist.appendCommitted(entries, core.unsaved);
}

function appendWelcome(
  env: StateEnv,
  msg: Welcome,
  suffix: readonly LogEntry[]
): void {
  const core = env.core;
  appendCommitted(core, suffix);
  keepEntries(env, msg, suffix);
  reconcile(env);
  if (msg.lastSeq !== core.lastSeq) {
    env.notify();
    env.sendSync();
    return;
  }
  core.synced = true;
  core.hasSyncedState = true;
  env.notify();
  env.flushOutbound();
}

export function applyWelcome(env: StateEnv, msg: Welcome): void {
  if (msg.fromSeq > 0 && cacheWasInvalidated(msg.entries))
    return invalidateCache(env);
  const lastSeq = env.core.lastSeq;
  const suffix = unseenEntries(msg.entries, lastSeq);
  switch (welcomeDisposition(msg, lastSeq, suffix)) {
    case 'reset':
      resetToEmpty(env);
      env.sendSync();
      return;
    case 'redundant':
      return;
    case 'behind-without-entries':
      return applyBehindWelcome(env, msg);
    case 'append':
      return appendWelcome(env, msg, suffix);
  }
}

export function ackQueued(env: StateEnv, commandId: string): void {
  if (dropQueued(env.core, commandId) === 'overlay') reconcile(env);
  env.persist.queueChanged();
}

type Answer = {
  readonly id: string;
  readonly entries: readonly LogEntry[];
};

export function answersIn(frame: Committed): readonly Answer[] {
  const { commandId, commands, entries } = frame;
  if (commandId !== undefined) return [{ id: commandId, entries }];
  let from = 0;
  return (commands ?? []).map(({ id, events }) => {
    const answered = entries.slice(from, from + events);
    from += events;
    return { id, entries: answered };
  });
}

function acknowledge(
  env: StateEnv,
  answers: readonly Answer[],
  asPredicted: boolean
): void {
  const { core } = env;
  const surprising = asPredicted
    ? answers.findIndex(({ id, entries }) => !tryFastAck(core, id, entries))
    : 0;
  if (surprising !== -1 || answers.length === 0) {
    for (const { id } of answers.slice(surprising)) dropQueued(core, id);
    reconcile(env);
  }
  if (answers.length > 0) env.persist.queueChanged();
}

function commitReceipts(env: StateEnv, answers: readonly Answer[]): void {
  for (const { id, entries } of answers)
    env.receipts.commit(id, entries, env.core.lastSeq);
}

export function applyCommitted(env: StateEnv, msg: Committed): void {
  if (cacheWasInvalidated(msg.entries)) return invalidateCache(env);
  const core = env.core;
  const { entries } = msg;
  const answers = answersIn(msg);
  const suffix =
    entries[0] !== undefined && entries[0].seq <= core.lastSeq
      ? unseenEntries(entries, core.lastSeq)
      : entries;
  if (suffix.length === 0) {
    if (answers.length === 0) return;
    for (const { id } of answers) ackQueued(env, id);
    commitReceipts(env, answers);
    env.notify();
    return;
  }
  if (!contiguous(suffix, core.lastSeq)) {
    core.synced = false;
    env.sendSync();
    env.notify();
    return;
  }
  appendCommitted(core, suffix);
  keepEntries(env, msg, suffix);
  acknowledge(env, answers, suffix === entries);
  commitReceipts(env, answers);
  env.notify();
}

export function connectTransport(
  transport: ClientTransport,
  onError: ((err: RoomError | Error) => void) | undefined
): void {
  const connecting = new Promise<void>((resolve) => {
    resolve(transport.connect());
  });
  void connecting.catch((err: unknown) => {
    onError?.(err instanceof Error ? err : new Error(String(err)));
  });
}

export function freeSpaceOnDevice(
  storage: ClientRoomStorage,
  onError: ((err: RoomError | Error) => void) | undefined
): void {
  void storage.freeSpace?.().catch((err: unknown) => {
    onError?.(err instanceof Error ? err : new Error(String(err)));
  });
}

export function syncFrame({
  entries,
  lastSeq,
  unsaved,
}: Pick<
  StateEnv['core'],
  'entries' | 'lastSeq' | 'unsaved'
>): ClientToServerWire {
  const returns = returnedEntries(unsaved, entries);
  return {
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.sync,
    fromSeq: lastSeq,
    keepsEntries: true,
    entryLimit: MAX_UNSAVED_READ_ENTRIES,
    ...(returns === null ? {} : { returns }),
  };
}

export function commandFrame(cmd: WireCommand): ClientToServerWire {
  return { v: WIRE_VERSION, kind: ROOM_WIRE_KIND.command, ...cmd };
}

const WAIT_WORTH_TELLING_MS = 1_000;

function withWait(command: WireCommand, now: number): WireCommand {
  const waitedMs = Math.round(now - command.ts);
  return waitedMs >= WAIT_WORTH_TELLING_MS ? { ...command, waitedMs } : command;
}

const MAX_FRAME_CHARACTERS = MAX_CLIENT_FRAME_BYTES / 4;

export function commandFrames(
  queue: readonly WireCommand[],
  perFrame: number,
  now: number
): readonly ClientToServerWire[] {
  const commands = queue.map((command) => withWait(command, now));
  if (perFrame <= 1) return commands.map(commandFrame);
  const groups: WireCommand[][] = [];
  let room = 0;
  for (const command of commands) {
    const size = JSON.stringify(command).length;
    const group = groups.at(-1);
    if (group === undefined || group.length >= perFrame || size > room) {
      groups.push([command]);
      room = MAX_FRAME_CHARACTERS - size;
    } else {
      group.push(command);
      room -= size;
    }
  }
  return groups.map((group) => {
    const [only] = group;
    return group.length === 1 && only !== undefined
      ? commandFrame(only)
      : { v: WIRE_VERSION, kind: ROOM_WIRE_KIND.commands, commands: group };
  });
}

export function applyRejected(env: AnyWireEnv, msg: Rejected): boolean {
  if (isSessionExpired(msg.error) && env.readmit()) {
    env.core.synced = false;
    env.notify();
    return false;
  }
  if (!msg.commandId.startsWith('signal:')) {
    ackQueued(env, msg.commandId);
    env.receipts.reject(msg.commandId, msg.error);
  }
  env.reportError(msg.error);
  env.notify();
  return true;
}
