import { type ActorDefinition, actorEntry } from '@platform/actor-shared/actor';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { plainDeepEqual } from '@platform/room-shared/plain-deep-equal';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomModule,
  RoomState,
} from '@platform/room-shared/types';
import { createClientCore, rebase } from './room-client-core';
import {
  type Overlay,
  type Projection,
  type RoomSeat,
  roomPatch,
  validProjection,
  validWork,
  type Work,
} from './room-client-protocol';
import {
  ackQueued,
  applyCommitted,
  applyWelcome,
  type StateEnv,
} from './room-client-wire';

export type {
  Projection,
  RoomSeat,
  StateFrame,
  Work,
} from './room-client-protocol';

type Module = RoomModule<RoomState, RoomCommandPayload, RoomEvent, string>;
type Core = StateEnv['core'];

export class LocalDecisionRequired extends Error {}

function restorePending(core: Core, work: Work) {
  if (work.queue.length === 0 && core.queue.length === 0) return;
  const known = new Map(core.queue.map((q) => [q.id, q]));
  const previous = new Map(core.optimistic);
  core.optimistic.clear();
  core.queue = work.queue.map((pending) => {
    if (typeof pending === 'string') {
      const events = previous.get(pending);
      if (events) core.optimistic.set(pending, events);
      return present(known.get(pending), 'known pending command');
    }
    if (pending.events) core.optimistic.set(pending.command.id, pending.events);
    return pending.command;
  });
}

function overlay(core: Core): Overlay | 'local' {
  const before = new Map(core.optimistic);
  const effects: Overlay['effects'] = [];
  try {
    rebase(core, effects);
  } catch (error) {
    if (!(error instanceof LocalDecisionRequired)) throw error;
    return 'local';
  }
  const predictions: Overlay['predictions'] = [];
  for (const { id } of core.queue) {
    const events = core.optimistic.get(id);
    if (!plainDeepEqual(before.get(id), events))
      predictions.push([id, events ?? null]);
  }
  return {
    display: roomPatch(core.committed, core.display),
    predictions,
    effects,
  };
}

function owner(module: Module) {
  let current: Core | undefined;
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
    const before = core.committed;
    core.synced = work.synced;
    core.hasSyncedState = work.hasSyncedState;
    restorePending(core, work);
    const { env, actions, needsRebase } = capture(core);
    const frame = work.frame;
    if (frame.kind === 'welcome') applyWelcome(env, frame);
    else if (frame.kind === 'committed') applyCommitted(env, frame);
    else {
      ackQueued(env, frame.commandId);
      actions.ack = true;
      actions.notify = true;
    }
    const appended = core.entries.length;
    core.entries = [];
    return {
      ...actions,
      appended,
      baseSeq: work.lastSeq,
      committed: actions.reset ? [] : roomPatch(before, core.committed),
      overlay: needsRebase() && !actions.reset ? overlay(core) : null,
      lastSeq: core.lastSeq,
      synced: core.synced,
      hasSyncedState: core.hasSyncedState,
    };
  };
}

export function roomDefinition(
  name: string,
  module: Module,
  registry: string | null = null
): ActorDefinition<Work, Projection> {
  return {
    name,
    input: (value): value is Work =>
      validWork(value) && value.registry === registry,
    output: validProjection,
    create: () => owner(module),
  };
}

export function roomActorEntry(name: string, module: Module) {
  return actorEntry(roomDefinition(name, module));
}

function capture(core: Core) {
  let reconcile = false;
  const actions = {
    reset: false,
    ack: false,
    sync: false,
    flush: false,
    notify: false,
  };
  const env: StateEnv = {
    core,
    reconcile: () => {
      reconcile = true;
    },
    receipts: {
      end: () => {},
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
  return { env, actions, needsRebase: () => reconcile };
}

export function registeredRoomActorEntry(
  name: string,
  registry: string,
  compose: (now: () => number, seat: () => RoomSeat) => Module
) {
  const definition: ActorDefinition<Work, Projection> = {
    name,
    input: (value): value is Work =>
      validWork(value) && value.registry === registry,
    output: validProjection,
    create: () => {
      let at = 0;
      let seat: RoomSeat | null = null;
      const reduce = owner(
        compose(
          () => at,
          () => present(seat, 'room seat')
        )
      );
      return (work) => {
        at = work.at;
        seat = work.seat;
        return reduce(work);
      };
    },
  };
  return actorEntry(definition);
}
