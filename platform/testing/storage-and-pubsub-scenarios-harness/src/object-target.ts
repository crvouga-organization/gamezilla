import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type { ScenarioProbe } from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type {
  FaultSpec,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import {
  breakRule,
  keptContracts,
} from '@platform/storage-scenarios-harness/kept-contracts';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import fc from 'fast-check';
import { withoutCryptoThreads } from './crypto-without-threads';
import type { ObjectArgs, ObjectParts, ObjectWorld } from './object-world';
import {
  LIFETIMES_MS,
  NAMES,
  startObjects,
  trouble,
  USERS,
} from './object-world';
import { acceptsRequestPosition } from './request-faults';
import { OBJECT_TROUBLES, type ObjectTrouble } from './s3-network';
import {
  changeWhileReading,
  erase,
  list,
  look,
  put,
  putAgain,
  read,
  WAYS_TO_CHANGE,
  WAYS_TO_READ,
} from './user-requests';

const MOST_RUNNING = 6;

const user = fc.constantFrom(0, 0, 1, 1, 1, 2);
const object = fc.constantFrom(0, 0, 0, 1, 1, 2);
const EVERY_OBJECT = NAMES.map((_, at) => at);

const hasRoom = ({ tally }: ObjectWorld): boolean =>
  tally.running < MOST_RUNNING;
const byUser = () => gen(fc.tuple(user));
const onObject = () => gen(fc.tuple(user, object));

const troubleOf = (name: ObjectTrouble) =>
  defineAction<ObjectWorld, [number, number?]>({
    name,
    sample: byUser,
    act: (world, whose, at) => trouble(world, whose, name, at),
  });

const OBJECT_ACTIONS = [
  defineAction({
    name: 'put',
    enabled: hasRoom,
    weight: 6,
    sample: onObject,
    act: put,
  }),
  defineAction({
    name: 'putAgain',
    enabled: (world: ObjectWorld) => hasRoom(world) && world.unclear.length > 0,
    weight: 3,
    act: putAgain,
  }),
  defineAction({
    name: 'erase',
    enabled: hasRoom,
    weight: 2,
    sample: onObject,
    act: (world: ObjectWorld, whose: number, at: number) =>
      erase(world, whose, [at]),
  }),
  defineAction({
    name: 'eraseAll',
    enabled: hasRoom,
    sample: byUser,
    act: (world: ObjectWorld, whose: number) =>
      erase(world, whose, EVERY_OBJECT),
  }),
  defineAction({
    name: 'read',
    enabled: hasRoom,
    weight: 6,
    sample: onObject,
    act: read,
  }),
  defineAction({
    name: 'look',
    enabled: hasRoom,
    weight: 2,
    sample: onObject,
    act: look,
  }),
  defineAction({
    name: 'list',
    enabled: hasRoom,
    weight: 3,
    sample: byUser,
    act: list,
  }),
  defineAction({
    name: 'changeWhileReading',
    enabled: hasRoom,
    weight: 5,
    sample: () =>
      gen(
        fc.tuple(
          user,
          object,
          fc.nat({ max: WAYS_TO_READ * WAYS_TO_CHANGE - 1 })
        )
      ),
    act: changeWhileReading,
  }),
  ...OBJECT_TROUBLES.map(troubleOf),
];

const FAULTS: Readonly<Record<string, FaultSpec>> = {
  requestIsLost: {
    fault: 'failed-request',
    boundary: 'server to S3, on the way there',
    level: 'ordinary',
    contract:
      'An HTTP request can fail before it reaches the service; the caller only learns that it failed.',
  },
  answerIsLost: {
    fault: 'delayed-acknowledgement',
    boundary: 'server to S3, on the way back',
    level: 'harsh',
    contract:
      'An HTTP connection can break after the service did the work and before the caller read the answer.',
  },
  storeIsBusy: {
    fault: 'resource-exhaustion',
    boundary: 'S3',
    level: 'ordinary',
    contract:
      'S3 answers 503 SlowDown when requests come too fast and does nothing for that request.',
  },
  pageIsShort: {
    fault: 'partial-completion',
    boundary: 'S3, while listing',
    level: 'ordinary',
    contract:
      'A page of ListObjectsV2 can hold fewer keys than were asked for; the rest follows with the continuation token.',
  },
  bodyBreaksOff: {
    fault: 'disconnect',
    boundary: 'server to S3, inside the answer',
    level: 'harsh',
    contract:
      'An HTTP connection can break in the middle of a body, after status and headers arrived.',
  },
};

const CONTRACT =
  'platform/object-store/object-store-shared/src/object-store-contract.ts';

const OBJECT_INVARIANTS = keptContracts(
  {
    findingsOf: ({ findings }: ObjectWorld) => findings,
    judge: () => undefined,
  },
  [
    {
      rule: 'apart',
      timing: 'step',
      guarantee: 'safety',
      id: 'objects.folders-stay-apart',
      contract:
        'What is stored in one folder never answers a request for another folder, although the names are the same.',
      scope: 'every read',
      severity: 'critical',
      evidence: 'the version from the other folder',
      basis:
        'platform/object-store/object-store-s3-server/tests/object-store.s3.contract.test.ts',
      trust: 'proven',
    },
    {
      rule: 'whole',
      timing: 'step',
      guarantee: 'safety',
      id: 'objects.an-answer-is-one-whole-version',
      contract:
        'Bytes, type and size of an answer belong to one stored version: never half of it, and never a mix of two.',
      scope: 'every read that succeeded',
      severity: 'critical',
      evidence: 'the bytes, the type and the size that came back',
      basis: CONTRACT,
      trust: 'proven',
    },
    {
      rule: 'current',
      timing: 'step',
      guarantee: 'safety',
      id: 'objects.a-name-answers-its-newest-version',
      contract:
        'A name answers the newest acknowledged version, or one written at the same time; a request that fails says so instead of answering that nothing is there.',
      scope: 'every read by a server without a cache',
      severity: 'critical',
      evidence: 'the name and the older answer',
      basis: CONTRACT,
      trust: 'proven',
    },
    {
      rule: 'listed',
      timing: 'step',
      guarantee: 'safety',
      id: 'objects.a-listing-names-what-is-there',
      contract:
        'A listing names every object that was there all the time, once and in order, and none that was gone all the time, however many pages it takes.',
      scope: 'every listing by a server without a cache',
      severity: 'high',
      evidence: 'the name that is missing or too much',
      basis: CONTRACT,
      trust: 'proven',
    },
    {
      rule: 'cached',
      timing: 'step',
      guarantee: 'safety',
      id: 'objects.a-cache-shows-its-own-writes',
      contract:
        'A store with a cache answers its own acknowledged writes at once, and the writes of others when the lifetime of its answers is over.',
      scope: 'every answer of the store with a cache',
      severity: 'high',
      evidence: 'the name and the older answer',
      basis:
        'platform/object-store/object-store-shared/tests/impl-layered.test.ts',
      trust: 'proven',
    },
    {
      rule: 'accepted',
      timing: 'step',
      guarantee: 'safety',
      id: 'objects.a-request-fails-only-with-the-store',
      contract:
        'A request fails only when the service or the way to it failed, not because of what other users do at the same time.',
      scope: 'every request that met no fault',
      severity: 'high',
      evidence: 'the error that the user got',
      basis: CONTRACT,
      trust: 'proven',
    },
    {
      rule: 'answered',
      timing: 'settled',
      guarantee: 'liveness',
      id: 'objects.a-failure-blocks-nobody',
      contract:
        'After the last fault every request is answered, and every user can write, read and list again.',
      scope: 'every user',
      severity: 'critical',
      evidence: 'the requests without an answer',
      basis: CONTRACT,
      trust: 'proven',
    },
  ]
);

function observeObjects({ tally, unclear, args }: ObjectWorld): Observation {
  return {
    lifetimeMs: args.lifetimeMs,
    latest: tally.latest,
    running: tally.running,
    done: tally.done,
    failed: tally.failed,
    unclear: unclear.length,
    troubles: tally.troubles,
  };
}

async function settleObjects({
  run,
  surface,
}: ScenarioProbe<ObjectWorld>): Promise<void> {
  const { network, tally, args, findings } = surface;
  network.calm();
  await run.advanceTime(0);
  for (const [whose] of USERS.entries()) {
    for (const at of EVERY_OBJECT) read(surface, whose, at);
    list(surface, whose);
  }
  await run.advanceTime(args.lifetimeMs + 1);
  const before = tally.done;
  tally.isCacheExpired = true;
  for (const [whose] of USERS.entries()) {
    for (const at of EVERY_OBJECT) read(surface, whose, at);
    list(surface, whose);
  }
  await run.advanceTime(0);
  tally.isCacheExpired = false;
  for (const [whose] of USERS.entries()) put(surface, whose, 0);
  await run.advanceTime(0);
  const expected = USERS.length * (EVERY_OBJECT.length + 2);
  if (tally.running > 0 || tally.done !== before + expected)
    breakRule(
      findings,
      'answered',
      `${String(tally.running)} requests have no answer, ${String(tally.done - before)} of ${String(expected)} succeeded`
    );
}

const PLACES: Readonly<Record<string, readonly number[]>> = {
  changeWhileReading: [
    USERS.length,
    NAMES.length,
    WAYS_TO_READ * WAYS_TO_CHANGE,
  ],
  put: [USERS.length, NAMES.length],
  erase: [USERS.length, NAMES.length],
  read: [USERS.length, NAMES.length],
  look: [USERS.length, NAMES.length],
};

function isObjectStep({ action, args }: ScenarioStep): boolean {
  if (Object.hasOwn(FAULTS, action)) {
    const [user, ...position] = args;
    return (
      typeof user === 'number' &&
      Number.isInteger(user) &&
      user >= 0 &&
      user < USERS.length &&
      acceptsRequestPosition(position)
    );
  }
  const most = PLACES[action] ?? [USERS.length];
  return args.every(
    (value, at) =>
      Number.isInteger(value) &&
      Number(value) >= 0 &&
      Number(value) < (most[at] ?? 0)
  );
}

export function objectTarget(id: string, parts: ObjectParts): ScenarioTarget {
  const system = defineSystem<ObjectWorld, ObjectArgs>({
    name: id,
    args: { lifetimeMs: 500 },
    sample: () =>
      gen(fc.record({ lifetimeMs: fc.constantFrom(...LIFETIMES_MS) })),
    runtimes: [
      defineRuntime({
        default: true,
        name: 'virtual',
        create: () => virtualTimeRuntime(),
      }),
    ],
    create: (session, args) => startObjects(session, args, parts),
    actions: OBJECT_ACTIONS,
  });
  const target = systemTarget<ObjectWorld>({
    id,
    title: 'Object store: several servers on one bucket',
    domain: 'persistence',
    sources: [
      'platform/object-store/object-store-shared',
      'platform/object-store/object-store-s3-server',
      'platform/object-store/object-store-s3-shared',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'S3 is an in-memory service that answers as MinIO does, and the real client sends it real signed requests. Names have no folders below them, so the parallel listing of folders is left to the tests of the client.',
    system,
    accepts: isObjectStep,
    overlapping: [
      'put',
      'putAgain',
      'erase',
      'eraseAll',
      'read',
      'look',
      'list',
      'changeWhileReading',
    ],
    faults: FAULTS,
    watchFaults: ({ network }) => network.watchFaults(),
    invariants: OBJECT_INVARIANTS,
    observe: observeObjects,
    settle: settleObjects,
    elapse: { minMs: 50, maxMs: 1_500 },
    maxSteps: 30,
  });
  return {
    ...target,
    play: (setup, drive, limits) =>
      withoutCryptoThreads(() => target.play(setup, drive, limits)),
  };
}

export const OBJECT_TARGET = objectTarget('infrastructure/objects', {});
