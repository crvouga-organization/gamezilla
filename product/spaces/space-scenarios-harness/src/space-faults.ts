import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type { FaultSpec } from '@platform/deterministic-scenario-shared/target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type {
  Action,
  CatalogAction,
} from '@platform/test-runtime-shared/effect';
import { oneOf } from './one-of';
import type { CallTrouble } from './room-calls';
import { SPACE_TOPIC } from './space-people';
import type { SpaceWorld } from './space-world';

const LATE_BY_MS = [50, 800, 4_000, 20_000] as const;
const UNREACHABLE_FOR_MS = [2_000, 20_000, 90_000] as const;

function isUndisturbed({ calls }: SpaceWorld): boolean {
  return calls.expected() === null && !calls.isClosed();
}

function nextCall(name: string, trouble: CallTrouble): Action<SpaceWorld> {
  return defineAction<SpaceWorld>({
    name,
    enabled: isUndisturbed,
    act: ({ calls }) => calls.expect(trouble),
  });
}

const nextCallFails = nextCall('nextCallFails', { kind: 'fails' });

const nextAnswerIsLost = nextCall('nextAnswerIsLost', {
  kind: 'loses its answer',
});

const nextCallIsLate = defineAction<SpaceWorld, [number]>({
  name: 'nextCallIsLate',
  enabled: isUndisturbed,
  sample: () => oneOf(LATE_BY_MS),
  act: ({ calls }, ms) => calls.expect({ kind: 'arrives late', ms }),
});

const roomIsUnreachable = defineAction<SpaceWorld, [number]>({
  name: 'roomIsUnreachable',
  weight: 0.5,
  enabled: isUndisturbed,
  sample: () => oneOf(UNREACHABLE_FOR_MS),
  act: ({ calls }, ms) => calls.closeFor(ms),
});

const workerStopsAfterSaving = defineAction<SpaceWorld>({
  name: 'workerStopsAfterSaving',
  enabled: ({ server }) => !server.willStop(),
  act: ({ server }) => server.stopAfterSaving(),
});

const workerStopsDuringTheCall = defineAction<SpaceWorld, [boolean]>({
  name: 'workerStopsDuringTheCall',
  weight: 0.5,
  enabled: isUndisturbed,
  sample: () => oneOf([true, false]),
  act: ({ calls }, arrives) =>
    calls.expect({ kind: 'outlives the worker', arrives }),
});

const nextAdmissionIsLate = defineAction<SpaceWorld, [number]>({
  name: 'nextAdmissionIsLate',
  enabled: ({ door }) => !door.willDelay(),
  sample: () => oneOf(LATE_BY_MS),
  act: ({ door }, ms) => door.delayNext(ms),
});

const roomRestarts = defineAction<SpaceWorld>({
  name: 'roomRestarts',
  weight: 0.5,
  enabled: ({ node, door }) =>
    node.inspect(SPACE_TOPIC) !== null && door.onTheWay() === 0,
  act: async ({ node }) => {
    const saved = node.exportTopic(SPACE_TOPIC);
    if (saved === null) return;
    await node.services.disconnect(SPACE_TOPIC, null);
    node.dropTopic(SPACE_TOPIC);
    await node.replaceTopic(SPACE_TOPIC, {
      ...saved,
      dedup: saved.dedup ?? {},
    });
  },
});

export const FAULT_ACTIONS: readonly CatalogAction<SpaceWorld>[] = [
  nextCallFails,
  nextCallIsLate,
  nextAnswerIsLost,
  roomIsUnreachable,
  workerStopsAfterSaving,
  workerStopsDuringTheCall,
  nextAdmissionIsLate,
  roomRestarts,
];

export const SPACE_FAULTS: Readonly<Record<string, FaultSpec>> = {
  nextCallFails: {
    fault: 'failed-request',
    boundary: 'outbox worker to room',
    level: 'ordinary',
    contract: 'A call to a room can fail before it arrives.',
  },
  nextCallIsLate: {
    fault: 'message-reordering',
    boundary: 'outbox worker to room',
    level: 'ordinary',
    contract:
      'A call can be on its way for seconds, and a call sent after it can arrive first.',
  },
  nextAnswerIsLost: {
    fault: 'delayed-acknowledgement',
    boundary: 'room to outbox worker',
    level: 'harsh',
    contract:
      'A call can take effect although the worker never hears the answer, so the outbox delivers it again.',
  },
  roomIsUnreachable: {
    fault: 'failed-request',
    boundary: 'outbox worker to room',
    level: 'harsh',
    contract:
      'A room can refuse every call for a while, for instance while it is deployed or overloaded.',
  },
  workerStopsAfterSaving: {
    fault: 'process-restart',
    boundary: 'request worker, between the commit and the first delivery',
    level: 'harsh',
    contract:
      'A worker can be stopped as soon as its change is saved; the round of every minute delivers what it left.',
  },
  workerStopsDuringTheCall: {
    fault: 'process-restart',
    boundary: 'outbox worker, while a call to the room is on its way',
    level: 'harsh',
    contract:
      'A worker can be stopped at any await; its call may arrive or not, and its lease on the delivery runs out.',
  },
  nextAdmissionIsLate: {
    fault: 'message-reordering',
    boundary: 'request worker to room, while a phone is being connected',
    level: 'ordinary',
    contract:
      'A worker reads the rights of a person first and connects them to the room second; a removal can reach the room in between.',
  },
  roomRestarts: {
    fault: 'process-restart',
    boundary: 'room process',
    level: 'harsh',
    contract:
      'A room can be evicted without warning; its connections close and it starts again from storage.',
  },
};

const LONGEST_MS: Readonly<Record<string, number>> = {
  [nextCallIsLate.name]: Math.max(...LATE_BY_MS),
  [nextAdmissionIsLate.name]: Math.max(...LATE_BY_MS),
  [roomIsUnreachable.name]: Math.max(...UNREACHABLE_FOR_MS),
};

export function acceptsWait({ action, args }: ScenarioStep): boolean {
  const longest = LONGEST_MS[action];
  if (longest === undefined) return true;
  const [ms] = args;
  return (
    typeof ms === 'number' && Number.isInteger(ms) && ms > 0 && ms <= longest
  );
}
