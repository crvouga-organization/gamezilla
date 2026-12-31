import type { Clock, Timers } from '@platform/clock-shared/types';
import type { Message } from '@platform/message-shared/message';
import { createDurableObjectAdapter } from '@platform/room-adapter-durable-object-server/adapter';
import type {
  DurableObjectInstance,
  DurableObjectInstanceState,
} from '@platform/room-adapter-durable-object-shared/types';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type { RoomModule, RoomState } from '@platform/room-shared/types';
import type { AlarmKv } from './alarm-kv';

export type WorldModule = RoomModule<RoomState, Message, Message, string>;

const STOPPED = 'this room object was stopped';

export function wasStopped(error: unknown): boolean {
  return error instanceof Error && error.message === STOPPED;
}

function stoppableTimers(timers: Timers) {
  const running = new Set<unknown>();
  const own: Timers = {
    ...timers,
    setTimeout: (fn, ms) => {
      const handle = timers.setTimeout(() => {
        running.delete(handle);
        fn();
      }, ms);
      running.add(handle);
      return handle;
    },
    clearTimeout: (handle) => {
      running.delete(handle);
      timers.clearTimeout(handle);
    },
  };
  return {
    own,
    isBusy: () => running.size > 0,
    stop: () => {
      for (const handle of running) timers.clearTimeout(handle);
      running.clear();
    },
  };
}

function storageWhile(kv: AlarmKv, isRunning: () => boolean): AlarmKv {
  return new Proxy(kv, {
    get(target, name) {
      const member: unknown = Reflect.get(target, name);
      if (typeof member !== 'function') return member;
      return async (...args: unknown[]): Promise<unknown> => {
        if (!isRunning()) throw new Error(STOPPED);
        const result: unknown = await Reflect.apply(member, target, args);
        if (!isRunning()) throw new Error(STOPPED);
        return result;
      };
    },
  });
}

export type RoomProcess = {
  readonly object: DurableObjectInstance;
  readonly isBusy: () => boolean;
  readonly stop: () => void;
};

export function startRoomProcess({
  module,
  kv,
  clock,
  timers,
  createId,
  state,
}: {
  readonly module: WorldModule;
  readonly kv: AlarmKv;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly createId: () => string;
  readonly state: Omit<DurableObjectInstanceState, 'storage'>;
}): RoomProcess {
  const { own, stop, isBusy } = stoppableTimers(timers);
  let isRunning = true;
  const RoomObject = createDurableObjectAdapter({
    modules: [module],
    clock,
    timers: own,
    createId,
    telemetry: () => ({ flushWith: () => undefined }),
    serviceIdentity: ROOM_SERVICE_IDENTITY,
  });
  const storage = storageWhile(kv, () => isRunning);
  return {
    object: new RoomObject({ ...state, storage }, {}),
    isBusy,
    stop: () => {
      isRunning = false;
      stop();
    },
  };
}
