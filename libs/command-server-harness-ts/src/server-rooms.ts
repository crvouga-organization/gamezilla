import type {
  Clock,
  Timers,
} from '@libs/space-scenarios-harness-ts/resting-timers';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import type { Message } from '@pkgs/message-shared-ts/message';
import { InMemoryRoomStorage } from '@pkgs/room-adapter-memory-shared-ts/room-storage';
import { RoomServer } from '@pkgs/room-root-server-ts/room-server';
import type { RoomServerConfig } from '@pkgs/room-root-shared-ts/room-server-types';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import { createTimerScheduleStack } from '@pkgs/room-root-shared-ts/timer-schedule-stack';
import type {
  RoomError,
  RoomModule,
  RoomState,
} from '@pkgs/room-root-shared-ts/types';

export type ServerRoomModule = RoomModule<RoomState, Message, Message, string>;

export type RoomRules = NonNullable<
  RoomServerConfig<RoomState, Message, Message, string>['authorize']
>;

export type RoomDecision = {
  readonly topic: string;
  readonly atMs: number;
  readonly commandId: string;
  readonly payload: Message;
  readonly identity: string;
  readonly before: RoomState;
  readonly after: RoomState | null;
  readonly refusal: RoomError | null;
};

export type RoomFailure = {
  readonly topic: string;
  readonly work: string;
  readonly error: unknown;
};

type RunningRoom = RoomServer<RoomState, Message, Message, string>;

type RoomProcess = {
  readonly server: RunningRoom;
  readonly alarmAtMs: () => number | null;
  readonly close: () => void;
};

type Room = {
  readonly storage: InMemoryRoomStorage;
  running: RoomProcess;
};

export type RoomPlan = {
  readonly moduleFor: (topic: string) => ServerRoomModule;
  readonly authorize: RoomRules;
  readonly decided: (decision: RoomDecision) => void;
  readonly failed: (failure: RoomFailure) => void;
};

type RoomArgs = RoomPlan & {
  readonly session: Session;
  readonly timers: Timers;
};

export type ServerRooms = {
  readonly port: RoomServicePort;
  readonly stateOf: (topic: string) => RoomState | null;
  readonly alarmAtMs: (topic: string) => number | null;
  readonly enter: (topic: string) => Promise<RunningRoom>;
  readonly restart: (topic: string) => Promise<void>;
};

function witnessed(
  module: ServerRoomModule,
  topic: string,
  decided: RoomArgs['decided']
): ServerRoomModule {
  return {
    ...module,
    decide: (before, command, identity) => {
      const result = module.decide(before, command, identity);
      decided({
        topic,
        atMs: command.ts,
        commandId: command.id,
        payload: command.payload,
        identity,
        before,
        after: result.ok
          ? result.events.reduce(
              (state, event) => module.reduce(state, event),
              before
            )
          : null,
        refusal: result.ok ? null : result.error,
      });
      return result;
    },
  };
}

function openRoom(
  { session, timers, moduleFor, authorize, decided, failed }: RoomArgs,
  topic: string,
  storage: InMemoryRoomStorage
): RoomProcess {
  const { createId } = session.ports;
  const clock: Clock = session.ports.clock;
  const failsAt = (work: string) => (error: unknown) =>
    failed({ topic, work, error });
  const schedule = createTimerScheduleStack({
    clock,
    timers,
    createId,
    topic,
    enqueueWake: (wake) => {
      void wake().catch(failsAt('scheduled work'));
    },
  });
  const server: RunningRoom = new RoomServer({
    topic,
    module: witnessed(moduleFor(topic), topic, decided),
    storage,
    authorize,
    clock,
    timers,
    effectHandlers: [schedule.handler],
    onError: failsAt('live play'),
  });
  schedule.bindInject((command) => server.injectCommand(command));
  return {
    server,
    alarmAtMs: () => schedule.runtime.earliestAt(),
    close: () => {
      server.dispose();
      schedule.dispose();
    },
  };
}

function servicePort(
  enter: ServerRooms['enter'],
  hasAuthority: RoomServicePort['hasAuthority'],
  failed: RoomPlan['failed']
): RoomServicePort {
  const send: RoomServicePort['send'] = async (topic, id, payload) => {
    const server = await enter(topic);
    try {
      return await server.injectServiceCommand({
        id,
        payload,
        identity: ROOM_SERVICE_IDENTITY,
      });
    } catch (error) {
      failed({ topic, work: `the message ${payload.type}`, error });
      throw error;
    }
  };
  const disconnect: RoomServicePort['disconnect'] = async (topic, identity) =>
    (await enter(topic)).disconnectActor(identity);
  return {
    read: async (topic) => (await enter(topic)).readCommittedState(),
    hasAuthority,
    setAvailability: async (topic, available) =>
      (await enter(topic)).setAvailability(available),
    send,
    disconnect,
    sendAndDisconnect: async (topic, id, payload, identity) => {
      const receipt = await send(topic, id, payload);
      await disconnect(topic, identity);
      return receipt;
    },
    eraseIdentity: async (topic, identity, replacement) =>
      (await enter(topic)).eraseIdentity({ identity, replacement }),
  };
}

export function createServerRooms(args: RoomArgs): ServerRooms {
  const rooms = new Map<string, Room>();
  const enter = async (topic: string): Promise<RunningRoom> => {
    let room = rooms.get(topic);
    if (room === undefined) {
      const storage = new InMemoryRoomStorage();
      room = { storage, running: openRoom(args, topic, storage) };
      rooms.set(topic, room);
    }
    const { server } = room.running;
    await server.ready;
    return server;
  };
  args.session.onDispose(() => {
    for (const { running } of rooms.values()) running.close();
  });
  return {
    port: servicePort(
      enter,
      async (topic) => rooms.get(topic)?.running.server.hasAuthority() ?? false,
      args.failed
    ),
    stateOf: (topic) =>
      rooms.get(topic)?.running.server.getCommittedState() ?? null,
    alarmAtMs: (topic) => rooms.get(topic)?.running.alarmAtMs() ?? null,
    enter,
    restart: async (topic) => {
      const room = rooms.get(topic);
      if (room === undefined) return;
      room.running.close();
      room.running = openRoom(args, topic, room.storage);
      await room.running.server.ready;
    },
  };
}
