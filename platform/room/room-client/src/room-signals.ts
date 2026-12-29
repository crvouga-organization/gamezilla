import type {
  LogEntry,
  RoomActor,
  RoomCommandPayload,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import { type Accessor, createMemo } from 'solid-js';
import type { RoomClient } from './room-client';
import {
  OFFLINE_STATUS,
  type Readable,
  type RoomStatus,
} from './room-readable';

export type RoomReadable<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
> = Pick<
  RoomClient<S, C, E, unknown>,
  'state' | 'status' | 'history' | 'roster' | 'command'
>;

type Source = {
  readonly watch: (listener: () => void) => () => void;
};
type Subscription = {
  readonly listeners: Set<() => void>;
  readonly unsubscribe: () => void;
};

const subscriptions = new WeakMap<Source, Subscription>();

function subscribeRoom(source: Source, listener: () => void): () => void {
  let subscription = subscriptions.get(source);
  if (subscription === undefined) {
    const listeners = new Set([listener]);
    const unsubscribe = source.watch(() => {
      for (const notify of [...listeners]) {
        if (listeners.has(notify)) notify();
      }
    });
    subscription = { listeners, unsubscribe };
    subscriptions.set(source, subscription);
  } else {
    subscription.listeners.add(listener);
  }
  const active = subscription;
  return () => {
    active.listeners.delete(listener);
    if (active.listeners.size > 0) return;
    if (subscriptions.get(source) !== active) return;
    subscriptions.delete(source);
    active.unsubscribe();
  };
}

const EMPTY_LOG: readonly never[] = Object.freeze([]);
const EMPTY_ROSTER: readonly RoomActor[] = Object.freeze([]);
export const EMPTY_ROOM_STATE: Readonly<RoomState> = Object.freeze({});

function createRoomRead<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  T,
>(
  room: Accessor<RoomReadable<S, C, E> | null>,
  read: (room: RoomReadable<S, C, E>) => Readable<T>,
  empty: T
): Accessor<T> {
  const source = createMemo<Accessor<T>>(() => {
    const current = room();
    if (current === null) return () => empty;
    const value = read(current);
    return createSubscriptionSignal({
      getSnapshot: value.read,
      subscribe: (listener) => subscribeRoom(value, listener),
    });
  });
  return () => source()();
}

export function createRoomSnapshot<
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(room: Accessor<RoomReadable<RoomState, C, E> | null>): Accessor<RoomState> {
  return createRoomRead(room, (r) => r.state, EMPTY_ROOM_STATE);
}

export function createRoomSelector<
  C extends RoomCommandPayload,
  E extends RoomEvent,
  R,
>(
  room: Accessor<RoomReadable<RoomState, C, E> | null>,
  selector: (state: RoomState) => R
): Accessor<R> {
  const snapshot = createRoomSnapshot(room);
  return createMemo(() => selector(snapshot()));
}

export function createRoomLog<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(
  room: Accessor<RoomReadable<S, C, E> | null>
): Accessor<readonly LogEntry<E>[]> {
  return createRoomRead(room, (r) => r.history, EMPTY_LOG);
}

export function createRoomRoster<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(
  room: Accessor<RoomReadable<S, C, E> | null>
): Accessor<readonly RoomActor[]> {
  return createRoomRead(room, (r) => r.roster, EMPTY_ROSTER);
}

export function createRoomDispatch<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(room: Accessor<RoomReadable<S, C, E> | null>): (payload: C) => void {
  return (payload) => {
    room()?.command(payload);
  };
}

export function createRoomStatus<
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(room: Accessor<RoomReadable<RoomState, C, E> | null>): Accessor<RoomStatus> {
  return createRoomRead(room, (r) => r.status, OFFLINE_STATUS);
}
