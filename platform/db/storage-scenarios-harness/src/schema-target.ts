import { present } from '@platform/assert-shared/present';
import { reconcileWorld } from '@platform/db-schema-harness/reconcile-world';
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
import { keptContracts } from './kept-contracts';
import type { SchemaArgs, SchemaParts, SchemaWorld } from './schema-world';
import {
  finishNewest,
  judgeStored,
  readRows,
  startSchema,
  startServer,
  writeRow,
} from './schema-world';

const SERVERS = 3;
const LAST_BURST = 24;
const MOST_RUNNING = 4;

const server = fc.nat({ max: SERVERS - 1 });
const hasRoom = ({ tally }: SchemaWorld): boolean =>
  tally.running < MOST_RUNNING;
const isLive = (world: SchemaWorld): boolean =>
  hasRoom(world) && world.ledger.completed.size > 0;
const liveVersion = ({ ledger }: SchemaWorld) =>
  fc.constantFrom(...ledger.completed);

const serverStarts = defineAction({
  name: 'serverStarts',
  enabled: hasRoom,
  weight: 5,
  sample: ({ ledger }: SchemaWorld) => {
    const last = ledger.chain.length - 1;
    const next = Math.min(last, Math.max(-1, ...ledger.started) + 1);
    return gen(
      fc.tuple(
        server,
        fc.oneof(
          { weight: 4, arbitrary: fc.constant(next) },
          { weight: 2, arbitrary: fc.nat({ max: last }) }
        )
      )
    );
  },
  act: startServer,
});

const write = defineAction({
  name: 'write',
  enabled: isLive,
  weight: 4,
  sample: (world: SchemaWorld) => gen(fc.tuple(server, liveVersion(world))),
  act: writeRow,
});

const read = defineAction({
  name: 'read',
  enabled: isLive,
  sample: (world: SchemaWorld) => gen(fc.tuple(server, liveVersion(world))),
  act: readRows,
});

function strike({ tally }: SchemaWorld, fault: () => void): void {
  tally.faults += 1;
  fault();
}

const serverCrashes = defineAction({
  name: 'serverCrashes',
  weight: 2,
  sample: () => gen(fc.tuple(server, fc.nat({ max: LAST_BURST }))),
  act: (world: SchemaWorld, index: number, after: number) =>
    strike(world, () => world.store.crash(index, after)),
});

const commitAnswerIsLost = defineAction<SchemaWorld, [number, number?]>({
  name: 'commitAnswerIsLost',
  enabled: ({ store }: SchemaWorld) => store.loseNextCommitAnswerOf !== null,
  sample: () => gen(fc.tuple(server)),
  act: (world, index, at) =>
    strike(world, () => world.store.loseNextCommitAnswerOf?.(index, at)),
});

const indexBuildIsInterrupted = defineAction<SchemaWorld, [number?]>({
  name: 'indexBuildIsInterrupted',
  enabled: ({ store }: SchemaWorld) => store.interruptNextIndexBuild !== null,
  act: (world, at) =>
    strike(world, () => world.store.interruptNextIndexBuild?.(at)),
});

const databaseRestarts = defineAction({
  name: 'databaseRestarts',
  act: (world: SchemaWorld) =>
    strike(world, () => {
      world.tally.running += 1;
      world.schedule(() => {
        void world.store.restart().finally(() => {
          world.tally.running -= 1;
        });
      });
    }),
});

const FAULTS: Readonly<Record<string, FaultSpec>> = {
  serverCrashes: {
    fault: 'process-restart',
    boundary: 'the server that changes the schema, at any statement',
    level: 'harsh',
    contract:
      'A process that changes the schema can be stopped after any statement; PostgreSQL then rolls its open transaction back.',
  },
  commitAnswerIsLost: {
    fault: 'delayed-acknowledgement',
    boundary: 'server to PostgreSQL, after the commit',
    level: 'harsh',
    contract:
      'A TCP connection can break after PostgreSQL committed and before the server read the answer to COMMIT.',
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
    boundary: 'the database process, or the app on the device',
    level: 'harsh',
    contract:
      'A database process or an app can stop at any moment; what was committed is still there when it starts again.',
  },
};

const CASE = 'platform/db/db-schema-harness/formal/assurance-case.json';

const SCHEMA_INVARIANTS = keptContracts(
  {
    findingsOf: ({ ledger }: SchemaWorld) => ledger.findings,
    judge: judgeStored,
  },
  [
    {
      id: 'schema.nothing-that-works-is-removed',
      rule: 'nothing-is-lost',
      contract:
        'No start removes or changes a column, or drops a working index, that was there before.',
      timing: 'step',
      guarantee: 'safety',
      severity: 'critical',
      scope: 'every column and every valid index',
      evidence: 'what is gone',
      basis: CASE,
      trust: 'proven',
    },
    {
      id: 'schema.a-completed-start-has-what-it-declares',
      rule: 'completed-has-declared',
      contract:
        'A server that started without an error finds every table, column and working index that its version declares, now and later.',
      timing: 'step',
      guarantee: 'safety',
      severity: 'critical',
      scope: 'every completed start',
      evidence: 'the missing column or index',
      basis: CASE,
      trust: 'proven',
    },
    {
      id: 'schema.rows-survive-every-start',
      rule: 'rows-survive',
      contract:
        'Every acknowledged row keeps its values while servers of any version start, stop and crash.',
      timing: 'step',
      guarantee: 'safety',
      severity: 'critical',
      scope: 'every acknowledged row',
      evidence: 'the row and the value it lost',
      basis: CASE,
      trust: 'proven',
    },
    {
      id: 'schema.earlier-rows-get-the-declared-value',
      rule: 'earlier-rows-are-filled',
      contract:
        'When a version adds a column with a value for earlier rows, the column never appears without that value in the rows that were already there.',
      timing: 'step',
      guarantee: 'safety',
      severity: 'high',
      scope: 'rows acknowledged before the column was added',
      evidence: 'the row without a value',
      basis: CASE,
      trust: 'proven',
    },
    {
      id: 'schema.live-versions-keep-working',
      rule: 'live-versions-work',
      contract:
        'Every version that has started can write and read its own columns, whatever other versions start next to it.',
      timing: 'step',
      guarantee: 'safety',
      severity: 'critical',
      scope: 'reads and writes of every completed version',
      evidence: 'the error that the version got',
      basis: CASE,
      trust: 'proven',
    },
    {
      id: 'schema.servers-can-start-at-once',
      rule: 'known-reason',
      contract:
        'A start fails only because of a fault or because the database is ahead of its version, not because another server starts at the same moment.',
      timing: 'step',
      guarantee: 'liveness',
      severity: 'high',
      scope: 'every start whose connection stayed open',
      evidence: 'the error of the start',
      basis:
        'platform/db/storage-scenarios-harness/tests/working-connections.test.ts',
      trust: 'proven',
    },
    {
      id: 'schema.a-second-start-changes-nothing',
      rule: 'second-run-changes-nothing',
      contract: 'Starting a version that is already in place changes nothing.',
      timing: 'settled',
      guarantee: 'quiescent',
      severity: 'medium',
      scope: 'the newest version',
      evidence: 'the version that changed the schema again',
      basis: CASE,
      trust: 'proven',
    },
    {
      id: 'schema.an-interrupted-start-can-be-finished',
      rule: 'can-be-finished',
      contract:
        'After a crash at any statement, starting the same version again completes it.',
      timing: 'settled',
      guarantee: 'recovery',
      severity: 'critical',
      scope: 'the newest version that was started',
      evidence: 'the version that cannot be completed',
      basis: CASE,
      trust: 'proven',
    },
  ]
);

function observeSchema({ args, ledger, tally }: SchemaWorld): Observation {
  return {
    engine: args.engine,
    versions: ledger.chain.length,
    completed: ledger.completed.size,
    running: tally.running,
    failed: tally.failed,
    unclear: tally.unclear,
    faults: tally.faults,
    rows: ledger.written.size,
  };
}

const VIRTUAL_RUNTIME = defineRuntime({
  default: true,
  name: 'virtual',
  create: () => virtualTimeRuntime(),
});

function isSchemaStep(step: ScenarioStep): boolean {
  return (
    acceptsCatalogFault(step, SERVERS) ??
    step.args.every(
      (arg) => typeof arg === 'number' && arg >= 0 && arg <= LAST_BURST
    )
  );
}

const ACTIONS = [
  serverStarts,
  write,
  read,
  serverCrashes,
  commitAnswerIsLost,
  indexBuildIsInterrupted,
  databaseRestarts,
];

export function schemaTarget(id: string, parts: SchemaParts): ScenarioTarget {
  const system = defineSystem<SchemaWorld, SchemaArgs>({
    name: id,
    args: { engine: 'postgres', mutations: [] },
    sample: () => present(reconcileWorld.sample, 'schema sampler')(),
    runtimes: [VIRTUAL_RUNTIME],
    create: (session, args) => startSchema(session, args, parts),
    actions: ACTIONS,
  });
  return systemTarget<SchemaWorld>({
    id,
    title: 'Schema changes: servers of several versions start on one database',
    domain: 'persistence',
    sources: [
      'platform/db/db-schema-shared',
      'platform/db/db-schema-postgres-shared',
      'platform/db/db-schema-sqlite-shared',
      'platform/db/db-schema-harness',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'PostgreSQL is an in-memory server with one session per connection. It builds an index in one step, so other servers never see one that is still being built.',
    system,
    accepts: isSchemaStep,
    overlapping: ['serverStarts', 'write', 'read', 'databaseRestarts'],
    faults: FAULTS,
    watchFaults: ({ store }, _step, initial) =>
      store.watchFaults(initial, Object.keys(FAULTS)),
    invariants: SCHEMA_INVARIANTS,
    observe: observeSchema,
    settle: async ({ run, surface }) => {
      surface.store.calm();
      await run.advanceTime(0);
      await finishNewest(surface, () => run.advanceTime(0));
    },
    maxSteps: 16,
  });
}

export const SCHEMA_TARGET = schemaTarget('storage/schema', {});
