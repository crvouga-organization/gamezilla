import { type ActorDefinition, actorEntry } from '@platform/actor-shared/actor';
import { assert } from '@platform/assert-shared/singleton';
import {
  isMessageEnvelope,
  isPlainRecord,
} from '@platform/message-shared/message';
import type { QueuedCommand } from '@platform/room-shared/core-storage';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomModule,
  RoomState,
} from '@platform/room-shared/types';
import {
  parseServerToClientWire,
  type ServerToClientWire,
} from '@platform/room-shared/wire';
import { createClientCore, rebase } from './room-client-core';
import {
  applyCommitted,
  applyWelcome,
  type StateEnv,
} from './room-client-wire';

type Module = RoomModule<RoomState, RoomCommandPayload, RoomEvent, string>;
export type StateFrame = Extract<
  ServerToClientWire,
  { kind: 'welcome' | 'committed' }
>;
export type Work = {
  at: number;
  registry: string | null;
  identity: string;
  seed: RoomState | null;
  lastSeq: number;
  synced: boolean;
  hasSyncedState: boolean;
  queue: QueuedCommand[];
  frame: StateFrame;
};
export type Projection = {
  committed: RoomState;
  display: RoomState;
  optimistic: [string, RoomEvent[]][];
  lastSeq: number;
  synced: boolean;
  hasSyncedState: boolean;
  appended: number;
  reset: boolean;
  invalidated: boolean;
  ack: boolean;
  sync: boolean;
  flush: boolean;
  notify: boolean;
};
function validFrame(raw: unknown) {
  const frame = parseServerToClientWire(raw);
  return frame?.kind === 'welcome' || frame?.kind === 'committed';
}
function validContext(value: Record<string, unknown>) {
  return (
    typeof value['identity'] === 'string' &&
    Number.isFinite(value['at']) &&
    (value['registry'] === null || typeof value['registry'] === 'string')
  );
}
function validWork(value: unknown): value is Work {
  if (!isPlainRecord(value)) return false;

  return (
    validFrame(value['frame']) &&
    validContext(value) &&
    (value['seed'] === null || isPlainRecord(value['seed'])) &&
    Number.isSafeInteger(value['lastSeq']) &&
    typeof value['synced'] === 'boolean' &&
    typeof value['hasSyncedState'] === 'boolean' &&
    Array.isArray(value['queue']) &&
    value['queue'].every(
      (q: unknown) =>
        isPlainRecord(q) &&
        typeof q['id'] === 'string' &&
        typeof q['ts'] === 'number' &&
        isMessageEnvelope(q['payload'])
    )
  );
}
function validProjection(value: unknown): value is Projection {
  return (
    isPlainRecord(value) &&
    isPlainRecord(value['committed']) &&
    isPlainRecord(value['display']) &&
    Number.isSafeInteger(value['lastSeq']) &&
    Number.isSafeInteger(value['appended']) &&
    [
      'synced',
      'hasSyncedState',
      'reset',
      'invalidated',
      'ack',
      'sync',
      'flush',
      'notify',
    ].every((key) => typeof value[key] === 'boolean') &&
    Array.isArray(value['optimistic']) &&
    value['optimistic'].every(
      (pair: unknown) =>
        Array.isArray(pair) &&
        typeof pair[0] === 'string' &&
        Array.isArray(pair[1]) &&
        pair[1].every(isMessageEnvelope)
    )
  );
}

function owner(module: Module) {
  let current: StateEnv['core'] | undefined;
  return (work: Work): Projection => {
    if (work.seed !== null) {
      current = createClientCore({
        module,
        identity: work.identity,
        effects: null,
      });
      current.committed = work.seed;
      current.lastSeq = work.lastSeq;
    }
    const core = current;
    assert.ok(
      core !== undefined &&
        core.identity === work.identity &&
        core.lastSeq === work.lastSeq,
      'room actor requires a matching cursor'
    );
    core.synced = work.synced;
    core.hasSyncedState = work.hasSyncedState;
    if (
      work.seed !== null ||
      core.queue.length !== work.queue.length ||
      core.queue.some((command, index) => command.id !== work.queue[index]?.id)
    ) {
      core.queue = work.queue.slice();
      rebase(core);
    }
    const { env, actions } = capture(core);
    if (work.frame.kind === 'welcome') applyWelcome(env, work.frame);
    else applyCommitted(env, work.frame);
    const appended = core.entries.length;
    core.entries = [];
    return {
      ...actions,
      appended,
      committed: core.committed,
      display: core.display,
      optimistic: [...core.optimistic],
      lastSeq: core.lastSeq,
      synced: core.synced,
      hasSyncedState: core.hasSyncedState,
    };
  };
}

export function roomDefinition(
  name: string,
  module: Module
): ActorDefinition<Work, Projection> {
  return {
    name,
    input: validWork,
    output: validProjection,
    create: () => owner(module),
  };
}

export function roomActorEntry(name: string, module: Module) {
  return actorEntry(roomDefinition(name, module));
}

function capture(core: StateEnv['core']) {
  const actions = {
    reset: false,
    invalidated: false,
    ack: false,
    sync: false,
    flush: false,
    notify: false,
  };
  const env: StateEnv = {
    core,
    receipts: {
      end: () => {
        actions.invalidated = true;
      },
      commit: () => {
        actions.ack = true;
      },
    },
    persist: {
      resetCommitted: () => {
        actions.reset = true;
      },
      queueChanged: () => {},
      appendCommitted: () => {},
    },
    sendSync: () => {
      actions.sync = true;
    },
    flushOutbound: () => {
      actions.flush = true;
    },
    notify: () => {
      actions.notify = true;
    },
  };
  return { env, actions };
}

export function committedRoomActorEntry(
  name: string,
  registry: string,
  compose: (now: () => number) => Module
) {
  const definition: ActorDefinition<Work, Projection> = {
    name,
    input: (value): value is Work =>
      validWork(value) &&
      value.registry === registry &&
      value.queue.length === 0,
    output: validProjection,
    create: () => {
      let at = 0;
      const reduce = owner(compose(() => at));
      return (work) => {
        at = work.at;
        return reduce(work);
      };
    },
  };
  return actorEntry(definition);
}
