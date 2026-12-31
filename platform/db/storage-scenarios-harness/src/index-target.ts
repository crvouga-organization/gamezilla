import { present } from '@platform/assert-shared/present';
import type { IndexParts } from '@platform/db-indexes-harness/index-safety-system';
import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type {
  FaultSpec,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import fc from 'fast-check';
import { acceptsCatalogFault } from './catalog-store';
import type { IndexArgs, IndexWorld, Lookup } from './index-world';
import {
  finishIndexes,
  judgeIndexes,
  LOOKUPS,
  startIndexes,
  tune,
  useLookup,
} from './index-world';
import { keptContracts } from './kept-contracts';

const SERVERS = 2;
const LAST_BURST = 60;
const MOST_RUNNING = 3;
const PAUSES = [1, 23, 24, 25, 49] as const;
const CHOICES: readonly (readonly Lookup[])[] = [
  [],
  ['author'],
  ['owner'],
  ['folder'],
  ['author', 'owner'],
  ['author', 'folder'],
  ['owner', 'folder'],
  LOOKUPS,
];

const server = fc.nat({ max: SERVERS - 1 });

const reconcile = defineAction({
  name: 'reconcile',
  enabled: ({ tally }: IndexWorld) => tally.running < MOST_RUNNING,
  weight: 6,
  sample: () => gen(fc.tuple(server)),
  act: tune,
});

const declareLookups = defineAction({
  name: 'declareLookups',
  weight: 3,
  sample: () => gen(fc.tuple(fc.nat({ max: CHOICES.length - 1 }))),
  act: (world: IndexWorld, chosen: number) => {
    world.wanted = new Set(present(CHOICES[chosen], 'a choice of lookups'));
  },
});

const runLookup = defineAction({
  name: 'runLookup',
  enabled: ({ served }: IndexWorld) => served.size > 0,
  weight: 3,
  sample: ({ served, wanted }: IndexWorld) => {
    const all = [...served.keys()];
    const retiring = all.filter((lookup) => !wanted.has(lookup));
    return gen(
      fc.tuple(fc.constantFrom(...(retiring.length > 0 ? retiring : all)))
    );
  },
  act: useLookup,
});

const hoursPass = defineAction({
  name: 'hoursPass',
  weight: 4,
  sample: () => gen(fc.tuple(fc.constantFrom(...PAUSES))),
  act: ({ tally }: IndexWorld, hours: number) => {
    tally.hours += hours;
  },
});

const serverCrashes = defineAction({
  name: 'serverCrashes',
  weight: 2,
  sample: () => gen(fc.tuple(server, fc.nat({ max: LAST_BURST }))),
  act: ({ cluster, tally }: IndexWorld, index: number, after: number) => {
    tally.faults += 1;
    cluster.crash(index, after);
  },
});

const indexBuildIsInterrupted = defineAction<IndexWorld, [number?]>({
  name: 'indexBuildIsInterrupted',
  act: ({ cluster, tally }, at) => {
    tally.faults += 1;
    cluster.interruptNextIndexBuild(at);
  },
});

const databaseRestarts = defineAction({
  name: 'databaseRestarts',
  act: ({ cluster, tally, scans }: IndexWorld) => {
    tally.faults += 1;
    tally.epoch += 1;
    scans.clear();
    cluster.restart();
  },
});

const ACTIONS = [
  reconcile,
  declareLookups,
  runLookup,
  hoursPass,
  serverCrashes,
  indexBuildIsInterrupted,
  databaseRestarts,
];

const FAULTS: Readonly<Record<string, FaultSpec>> = {
  serverCrashes: {
    fault: 'process-restart',
    boundary: 'the server that changes the indexes, at any statement',
    level: 'harsh',
    contract:
      'A process can be stopped after any statement; what PostgreSQL committed until then stays, and the lease of the process stays until it expires.',
  },
  indexBuildIsInterrupted: {
    fault: 'partial-completion',
    boundary: 'PostgreSQL, while it builds an index beside running writes',
    level: 'harsh',
    contract:
      'PostgreSQL leaves an invalid index behind when a concurrent index build is cancelled or fails.',
  },
  databaseRestarts: {
    fault: 'process-restart',
    boundary: 'the database process',
    level: 'harsh',
    contract:
      'After a crash PostgreSQL recovers what was committed and starts its usage statistics again from zero.',
  },
};

const SPECS = 'platform/db/specs';

const INDEX_INVARIANTS = keptContracts(
  { findingsOf: ({ findings }: IndexWorld) => findings, judge: judgeIndexes },
  [
    {
      id: 'indexes.protected-indexes-stay',
      rule: 'protected-stay',
      contract:
        'A run never changes a unique index or an index that the schema declares, whatever its name is.',
      timing: 'step',
      guarantee: 'safety',
      severity: 'critical',
      scope: 'every index that the reconciler does not own',
      evidence: 'the index that is gone or changed',
      basis: `${SPECS}/ownership.feature`,
      trust: 'proven',
    },
    {
      id: 'indexes.only-long-unused-indexes-are-removed',
      rule: 'only-unused-are-removed',
      contract:
        'A working index is removed only after a full day in which it was neither declared nor used.',
      timing: 'step',
      guarantee: 'safety',
      severity: 'critical',
      scope: 'every working index of the reconciler',
      evidence: 'the lookup that lost its index',
      basis: `${SPECS}/retirement.feature`,
      trust: 'proven',
    },
    {
      id: 'indexes.a-report-says-what-happened',
      rule: 'report-is-true',
      contract:
        'A run reports a change as completed only when the database shows it.',
      timing: 'step',
      guarantee: 'safety',
      severity: 'high',
      scope: 'every completed action of every run',
      evidence: 'the action that did not happen',
      basis: `${SPECS}/execution.feature`,
      trust: 'proven',
    },
    {
      id: 'indexes.a-finished-run-serves-every-declared-lookup',
      rule: 'declared-are-served',
      contract:
        'When a run leaves nothing undone, every lookup that it declares has a working index.',
      timing: 'step',
      guarantee: 'safety',
      severity: 'high',
      scope: 'every run that finished everything',
      evidence: 'the lookup without a working index',
      basis: `${SPECS}/execution.feature`,
      trust: 'proven',
    },
    {
      id: 'indexes.a-run-keeps-its-build-limit',
      rule: 'build-limit',
      contract: 'One run builds at most as many indexes as its settings allow.',
      timing: 'step',
      guarantee: 'safety',
      severity: 'medium',
      scope: 'every run',
      evidence: 'the number of builds and the limit',
      basis: `${SPECS}/budgets.feature`,
      trust: 'proven',
    },
    {
      id: 'indexes.a-run-fails-only-because-of-a-fault',
      rule: 'known-reason',
      contract:
        'A run whose connection stays open ends with a report, also when another run is at work.',
      timing: 'step',
      guarantee: 'liveness',
      severity: 'medium',
      scope: 'every run whose connection stayed open',
      evidence: 'the error of the run',
      basis: `${SPECS}/execution.feature and platform/db/db-indexes-postgres-harness/tests/reconcile-safety.contract.test.ts`,
      trust: 'proven',
    },
    {
      id: 'indexes.an-interrupted-run-can-be-finished',
      rule: 'can-be-finished',
      contract:
        'After an interruption at any statement, later runs finish the work once the lease has expired.',
      timing: 'settled',
      guarantee: 'recovery',
      severity: 'critical',
      scope: 'the last declared lookups',
      evidence: 'that work is left',
      basis: `${SPECS}/persisted-interruption.feature`,
      trust: 'proven',
    },
    {
      id: 'indexes.a-second-run-changes-nothing',
      rule: 'second-run-changes-nothing',
      contract: 'A run after a finished run changes no index.',
      timing: 'settled',
      guarantee: 'quiescent',
      severity: 'medium',
      scope: 'the run after recovery',
      evidence: 'that the indexes changed again',
      basis: `${SPECS}/execution.feature`,
      trust: 'proven',
    },
  ]
);

function observeIndexes(world: IndexWorld): Observation {
  const { args, served, wanted, tally, runs } = world;
  return {
    mostBuilds: args.mostBuilds,
    isBuilt: args.isBuilt,
    served: served.size,
    wanted: wanted.size,
    running: tally.running,
    failed: tally.failed,
    faults: tally.faults,
    clean: runs.filter(({ isClean }) => isClean).length,
  };
}

const isLookup = (arg: unknown): arg is Lookup =>
  LOOKUPS.some((lookup) => lookup === arg);

function isIndexStep(step: ScenarioStep): boolean {
  return (
    acceptsCatalogFault(step, SERVERS) ??
    step.args.every(
      (arg) =>
        isLookup(arg) ||
        (typeof arg === 'number' && arg >= 0 && arg <= LAST_BURST)
    )
  );
}

const VIRTUAL_RUNTIME = defineRuntime({
  default: true,
  name: 'virtual',
  create: () => virtualTimeRuntime(),
});

export function indexTarget(id: string, parts: IndexParts): ScenarioTarget {
  const system = defineSystem<IndexWorld, IndexArgs>({
    name: id,
    args: { mostBuilds: 3, isBuilt: false },
    sample: () =>
      gen(
        fc.record({
          mostBuilds: fc.integer({ min: 1, max: 3 }),
          isBuilt: fc.constantFrom(true, true, false),
        })
      ),
    runtimes: [VIRTUAL_RUNTIME],
    create: (session, args) => startIndexes(session, args, parts),
    actions: ACTIONS,
  });
  return systemTarget<IndexWorld>({
    id,
    title: 'Index changes: servers build and retire indexes for lookups',
    domain: 'persistence',
    sources: [
      'platform/db/db-indexes-shared',
      'platform/db/db-indexes-postgres-shared',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'PostgreSQL is an in-memory server that builds an index in one step. It does not count index use, so the simulation supplies the usage statistics.',
    system,
    accepts: isIndexStep,
    overlapping: ['reconcile', 'databaseRestarts'],
    faults: FAULTS,
    watchFaults: ({ cluster }, _step, initial) =>
      cluster.watchFaults(initial, Object.keys(FAULTS)),
    invariants: INDEX_INVARIANTS,
    observe: observeIndexes,
    settle: async ({ run, surface }) => {
      surface.cluster.calm();
      await run.advanceTime(0);
      await finishIndexes(surface, () => run.advanceTime(0));
    },
    maxSteps: 14,
  });
}

export const INDEX_TARGET = indexTarget('storage/indexes', {});
