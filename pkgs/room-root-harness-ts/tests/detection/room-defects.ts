import { systemTarget } from '@pkgs/deterministic-scenario-shared-ts/system-target';
import type { KnownDefect } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { InMemoryClientStorage } from '@pkgs/room-adapter-memory-shared-ts/client-storage';
import { InMemoryRoomStorage } from '@pkgs/room-adapter-memory-shared-ts/room-storage';
import type { BootRoomOpts } from '@pkgs/room-root-harness-ts/boot';
import { exampleApp } from '@pkgs/room-root-harness-ts/example-app-app';
import { ClaimRoom, TallyChanged } from '@pkgs/room-root-harness-ts/game-room';
import { ROOM_TARGET, roomDefinition } from '@pkgs/room-root-harness-ts/system';
import type { RoomModule } from '@pkgs/room-root-shared-ts/types';

const { module } = exampleApp;

type DefectParts = {
  readonly module?: typeof module;
  readonly open?: () => BootRoomOpts;
};

function withModule(change: Partial<typeof module>): typeof module {
  const changed: RoomModule<never, never, never, string> | typeof module = {
    ...module,
    ...change,
  };
  return changed;
}

type SavedTopic = NonNullable<ReturnType<InMemoryRoomStorage['exportTopic']>>;
type TopicChange = Partial<Pick<SavedTopic, 'entries' | 'dedup'>>;

function changeTopic(
  storage: InMemoryRoomStorage,
  topic: string,
  change: (saved: SavedTopic) => TopicChange
): void {
  const saved = storage.exportTopic(topic);
  if (saved === null) return;
  const next = { ...saved, ...change(saved) };
  storage.replaceTopic(topic, {
    liveState: next.liveState,
    entries: next.entries,
    dedup: next.dedup ?? {},
  });
}

function afterCommits(
  count: number,
  change: (saved: SavedTopic) => TopicChange
): BootRoomOpts {
  const storage = new InMemoryRoomStorage();
  const commit = storage.commitCommand.bind(storage);
  return {
    storage: Object.assign(storage, {
      commitCommand: async (
        ...[topic, commandId, entries]: Parameters<typeof commit>
      ) => {
        await commit(topic, commandId, entries);
        if (storage.exportTopic(topic)?.entries.length === count)
          changeTopic(storage, topic, change);
      },
    }),
  };
}

function commitsARepeatAgain(): BootRoomOpts {
  const storage = new InMemoryRoomStorage();
  const commit = storage.commitCommand.bind(storage);
  return {
    storage: Object.assign(storage, {
      getDedupOutcome: async () => null,
      commitCommand: async (
        ...[topic, commandId, entries]: Parameters<typeof commit>
      ) => {
        changeTopic(storage, topic, ({ dedup }) => ({
          dedup: Object.fromEntries(
            Object.entries(dedup ?? {}).filter(([id]) => id !== commandId)
          ),
        }));
        await commit(topic, commandId, entries);
      },
    }),
  };
}

function rewritesHistory(): BootRoomOpts {
  return afterCommits(4, ({ entries }) => ({
    entries: entries.map((entry, index) =>
      index === 1 ? { ...entry, event: TallyChanged({ by: 5 }) } : entry
    ),
  }));
}

function losesAnOldEvent(): BootRoomOpts {
  return afterCommits(5, ({ entries }) => ({
    entries: entries.filter(({ seq }) => seq !== 2),
  }));
}

function acknowledgesBeforeSaving(): BootRoomOpts {
  const storage = new InMemoryRoomStorage();
  const load = storage.loadEventsAfter.bind(storage);
  let opened = 0;
  return {
    storage: Object.assign(storage, {
      loadEventsAfter: async (topic: string, after: number, limit?: number) => {
        const entries = await load(topic, after, limit);
        const saved = storage.exportTopic(topic);
        opened += after === 0 && limit !== undefined ? 1 : 0;
        if (opened < 2 || saved === null || entries.length === 0)
          return entries;
        opened = 0;
        const kept = saved.entries.slice(0, -1);
        storage.replaceTopic(topic, {
          liveState: saved.liveState,
          entries: kept,
          dedup: saved.dedup ?? {},
        });
        return load(topic, after, limit);
      },
    }),
  };
}

function queueThatForgets(): BootRoomOpts {
  return {
    openClientStorage: () => {
      const storage = new InMemoryClientStorage();
      const save = storage.saveQueued.bind(storage);
      return Object.assign(storage, {
        saveQueued: (queue: Parameters<typeof save>[0]) =>
          save(queue.slice(0, 1)),
      });
    },
  };
}

function hiddenMemory(): DefectParts {
  let taps = 0;
  return {
    module: withModule({
      reduce: (state, event) => {
        if (TallyChanged.is(event)) taps += 1;
        return taps % 7 === 6 ? state : module.reduce(state, event);
      },
    }),
    open: () => {
      taps = 0;
      return {};
    },
  };
}

function anyoneTakesOver(): DefectParts {
  return {
    module: withModule({
      decide: (state, command, identity) =>
        ClaimRoom.is(command.payload)
          ? module.decide(module.initial(), command, identity)
          : module.decide(state, command, identity),
    }),
  };
}

function defect(
  name: string,
  breaks: string,
  build: () => DefectParts
): KnownDefect {
  const parts = build();
  return {
    name,
    breaks,
    faulty: systemTarget(
      roomDefinition(`services/room@${name}`, {
        name: `room.${name}`,
        app: { ...exampleApp, module: parts.module ?? module },
        ...(parts.open === undefined ? {} : { open: parts.open }),
      })
    ),
    correct: ROOM_TARGET,
  };
}

export const ROOM_DEFECTS: readonly KnownDefect[] = [
  defect('commits-a-repeat-again', 'room.every-event-has-one-command', () => ({
    open: commitsARepeatAgain,
  })),
  defect('rewrites-history', 'room.commands-commit-once', () => ({
    open: rewritesHistory,
  })),
  defect('loses-an-old-event', 'room.log-is-contiguous', () => ({
    open: losesAnOldEvent,
  })),
  defect('acknowledges-before-saving', 'crash', () => ({
    open: acknowledgesBeforeSaving,
  })),
  defect('forgets-queued-commands', 'room.unsent-commands-are-durable', () => ({
    open: queueThatForgets,
  })),
  defect('hidden-memory', 'room.state-is-its-log', hiddenMemory),
  defect('hidden-memory', 'room.quiet-clients-agree', hiddenMemory),
  defect('hidden-memory', 'room.recovers-to-agreement', hiddenMemory),
  defect('anyone-takes-over', 'room.owner-never-moves', anyoneTakesOver),
];
