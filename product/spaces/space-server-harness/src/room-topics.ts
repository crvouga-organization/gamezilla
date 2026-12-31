import type { Message } from '@platform/message-shared/message';
import { InMemoryRoomStorage } from '@platform/room-adapter-memory-shared/room-storage';
import { RoomServer } from '@platform/room-server/room-server';
import { createTimerScheduleStack } from '@platform/room-shared/timer-schedule-stack';
import type { RoomModule, RoomState } from '@platform/room-shared/types';
import type { EnvTime } from '@product/app-module-shared/sync';
import type { GameDefinition } from '@product/spaces-shared/game';
import type { composeRoomModules } from '@product/spaces-shared/load-game-plugins';
import { createSpaceRoomAuthorizer } from '@product/spaces-shared/space-room-authorize';

type SpaceModule = RoomModule<RoomState, Message, Message, string>;
type RoomModules = ReturnType<typeof composeRoomModules>;
export type TopicEntry = {
  readonly server: RoomServer<RoomState, Message, Message, string>;
  readonly storage: InMemoryRoomStorage;
  readonly disposeSchedule: () => void;
  readonly ready: Promise<void>;
  readonly connections: Map<
    string,
    { readonly identity: string; readonly close: () => void }
  >;
};

function createTopicEntry(
  topic: string,
  env: EnvTime & { readonly readRoom: (topic: string) => Promise<RoomState> },
  module: SpaceModule,
  games: readonly GameDefinition[]
): TopicEntry {
  const storage = new InMemoryRoomStorage();
  const schedule = createTimerScheduleStack({
    clock: env.clock,
    timers: env.timers,
    createId: env.createId,
    topic,
  });
  const server = new RoomServer<RoomState, Message, Message, string>({
    topic,
    module,
    storage,
    readRoom: env.readRoom,
    clock: env.clock,
    authorize: createSpaceRoomAuthorizer(games),
    timers: env.timers,
    effectHandlers: [schedule.handler],
    onForgotten: () => schedule.runtime.replaceAll([]),
  });
  schedule.bindInject((cmd) =>
    server.injectCommand({
      id: cmd.id,
      payload: cmd.payload,
      identity: cmd.identity,
    })
  );
  return {
    server,
    storage,
    disposeSchedule: () => {
      server.dispose();
      schedule.dispose();
    },
    ready: server.ready,
    connections: new Map(),
  };
}

type TopicRegistry = {
  readonly topics: Map<string, TopicEntry>;
  readonly getOrCreate: (topic: string) => TopicEntry;
};

export function createTopicRegistry(args: {
  readonly env: EnvTime;
  readonly games: readonly GameDefinition[];
  readonly modules: RoomModules;
  readonly onCreated: () => void;
}): TopicRegistry {
  const topics = new Map<string, TopicEntry>();
  const getOrCreate = (topic: string): TopicEntry => {
    const existing = topics.get(topic);
    if (existing !== undefined) return existing;
    const module = args.modules.find((item) =>
      topic.startsWith(`${item.name}:`)
    );
    if (module === undefined) throw new Error(`Unknown room topic ${topic}`);
    const entry = createTopicEntry(
      topic,
      {
        ...args.env,
        readRoom: async (sourceTopic) => {
          const source = topics.get(sourceTopic);
          if (source === undefined)
            throw new Error('source room is unavailable');
          await source.ready;
          return source.server.readCommittedState();
        },
      },
      module,
      args.games
    );
    topics.set(topic, entry);
    args.onCreated();
    return entry;
  };
  return { topics, getOrCreate };
}
