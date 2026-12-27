import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { createEmulatesPostgresTestClient } from '@platform/db-schema-postgres-server/emulates-postgres-test-client';
import { readPostgresCatalog } from '@platform/db-schema-postgres-shared/catalog';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import type { IntrospectedCatalog } from '@platform/db-schema-shared/types';
import { readSqliteCatalog } from '@platform/db-schema-sqlite-shared/catalog';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type {
  SystemDefinition,
  SystemInvariant,
} from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import fc from 'fast-check';
import {
  createFaultController,
  type Fault,
  faultyClient,
} from './fault-client';
import { insertRow, selectColumns } from './probe-statements';
import { recoveryInvariant } from './reconcile-recovery';
import type {
  CatalogFacts,
  ColumnFacts,
  EngineName,
  World,
  WorldArgs,
} from './reconcile-world-model';
import { SIMULATED_ENGINES, versionAt } from './reconcile-world-model';
import {
  acknowledgedRowsSurvive,
  catalogOnlyGrows,
  deployedVersionsStaySupported,
  failedReconcileLeavesNoTrace,
  olderBuildOnlyAddsWhatItDeclares,
  onlySafeStatementsRun,
  successfulReconcileIsIdempotent,
  tablePhaseIsAtomic,
} from './reconcile-world-properties';
import { buildChain, type ChainVersion, type Mutation } from './schema-chain';

function toFacts(catalog: IntrospectedCatalog) {
  const { tables, indexes } = catalog;
  const out = new Map<string, ColumnFacts>();
  for (const [name, table] of tables) {
    out.set(
      name,
      new Map(
        table.columns.map((col) => [
          col.name,
          `${String(col.type)}/${col.physical}`,
        ])
      )
    );
  }
  return {
    catalog,
    tables: out,
    indexes: new Set(
      indexes.filter((ix) => ix.invalid !== true).map((ix) => ix.name)
    ),
  };
}

async function openDatabase(engine: EngineName, latest: ChainVersion) {
  if (engine === 'postgres') {
    const bundle = await createEmulatesPostgresTestClient('dst_world');
    const client = bundle.sqlClient;
    return {
      client,
      read: () => readPostgresCatalog(client, latest.schema._declared),
      dispose: () => bundle.close(),
    };
  }
  const client = SqlClientImplBunSqlite.openMemory();
  await client.connect();
  const names = new Set(latest.tables.map(({ name }) => name));
  return {
    client,
    read: () => readSqliteCatalog(client, names),
    dispose: () => client.disconnect(),
  };
}

export async function openWorld(args: WorldArgs): Promise<World> {
  const chain = buildChain(args.mutations);
  const controller = createFaultController();
  const db = await openDatabase(
    args.engine,
    present(chain.at(-1), 'last chain version')
  );
  return {
    engine: args.engine,
    chain,
    controller,
    client: faultyClient(db.client, controller),
    introspect: async () => toFacts(await db.read()),
    reconciled: new Set(),
    deployed: new Set(),
    acked: new Map(),
    dispose: db.dispose,
    newestInterrupted: null,
    nextRow: 0,
    previous: { tables: new Map(), indexes: new Set() },
    outcome: null,
    secondRunStatements: null,
    readFailure: null,
  };
}

export async function reconcileOnce(
  world: World,
  version: number
): Promise<void> {
  const target = versionAt(world, version);
  if (world.engine === 'postgres') {
    await reconcilePostgresSchema(
      world.client,
      target.schema,
      createPostgresDbScope('dst_world'),
      { indexPhase: 'inline' }
    );
    return;
  }
  await reconcileSqliteSchema(world.client, target.schema);
}

function declaredColumns(world: World, version: number): readonly string[] {
  const table = versionAt(world, version).tables[0];
  return table === undefined ? [] : table.columns.map((column) => column.name);
}

function columnType(world: World, version: number, name: string): string {
  const table = versionAt(world, version).tables[0];
  return table?.columns.find((column) => column.name === name)?.type ?? 'text';
}

function olderBuildDrift(
  s: World,
  version: number,
  before: CatalogFacts,
  error: unknown
): boolean {
  if (s.engine !== 'postgres' || !(error instanceof Error)) return false;
  const [heading, ...details] = error.message.split('\n');
  if (heading !== 'db-schema postgres reconcile drift:' || details.length === 0)
    return false;
  const target = versionAt(s, version);
  const latest = versionAt(s, s.chain.length - 1);
  return details.every((line) => {
    const [, table, column] =
      /^(\w+)\.(\w+): column not declared by this build\b/.exec(line) ?? [];
    if (!table || !column || !before.tables.get(table)?.has(column))
      return false;
    const declares = (build: ChainVersion) =>
      build.tables.some(
        (entry) =>
          entry.name === table &&
          [...entry.columns, ...entry.retired].some(
            ({ name }) => name === column
          )
      );
    return declares(latest) && !declares(target);
  });
}

export async function attemptReconcile(
  s: World,
  version: number,
  fault: Fault
): Promise<void> {
  const before = await s.introspect();
  s.controller.arm(fault);
  let failed = false;
  try {
    await reconcileOnce(s, version);
  } catch (error) {
    if (
      !s.controller.isInjected(error) &&
      !olderBuildDrift(s, version, before, error)
    )
      throw error;
    failed = true;
  } finally {
    s.controller.disarm();
  }
  const statements = [...s.controller.statements];
  const { committed, commits } = s.controller;
  const injected = s.controller.injected;
  if (injected)
    s.newestInterrupted = Math.max(s.newestInterrupted ?? version, version);
  const after = await s.introspect();
  s.secondRunStatements = null;
  if (!failed) {
    s.reconciled.add(version);
    s.controller.arm({ kind: 'none' });
    await reconcileOnce(s, version);
    s.secondRunStatements = [...s.controller.statements];
    s.controller.disarm();
  }
  s.outcome = {
    version,
    fault: injected ? fault : { kind: 'none' },
    failed,
    committed,
    commits,
    before,
    after,
    statements,
    newest: Math.max(-1, ...s.reconciled),
  };
}

const versionIn = (s: World) => fc.integer({ min: 0, max: s.chain.length - 1 });

const reconcile = defineAction({
  name: 'reconcile',
  weight: 6,
  sample: (s: World) =>
    gen(fc.tuple(versionIn(s), fc.constant<Fault>({ kind: 'none' }))),
  act: attemptReconcile,
});

function interrupted(name: string, kind: 'fail' | 'lose-connection') {
  return defineAction({
    name,
    sample: (s: World) =>
      gen(fc.tuple(versionIn(s), fc.integer({ min: 1, max: 14 }))),
    act: (s: World, version: number, at: number) =>
      attemptReconcile(s, version, { kind, at }),
  });
}

const lostCommit = defineAction<World, [number, number?]>({
  name: 'loseReconcileCommitAnswer',
  sample: (s: World) => gen(fc.tuple(versionIn(s))),
  act: (s: World, version: number, at = 1) =>
    attemptReconcile(s, version, { kind: 'ambiguous-commit', at }),
});

const deploy = defineAction({
  name: 'deploy',
  weight: 2,
  enabled: (s: World) => [...s.reconciled].some((v) => !s.deployed.has(v)),
  sample: (s: World) => (rng) => {
    const open = [...s.reconciled].filter((v) => !s.deployed.has(v));
    return present(open[Math.floor(rng.next() * open.length)], 'open version');
  },
  act: (s: World, version: number) => {
    s.deployed.add(version);
    s.outcome = null;
  },
});

const rollback = defineAction({
  name: 'rollback',
  weight: 1,
  enabled: (s: World) => s.deployed.size > 1,
  sample: (s: World) => (rng) => {
    const live = [...s.deployed];
    return present(live[Math.floor(rng.next() * live.length)], 'live version');
  },
  act: (s: World, version: number) => {
    s.deployed.delete(version);
    s.outcome = null;
  },
});

const write = defineAction({
  name: 'write',
  weight: 4,
  enabled: (s: World) => s.deployed.size > 0,
  sample: (s: World) => (rng) => {
    const live = [...s.deployed];
    return present(live[Math.floor(rng.next() * live.length)], 'live version');
  },
  act: async (s: World, version: number) => {
    const id = `row-${String(s.nextRow)}`;
    s.nextRow += 1;
    const columns = declaredColumns(s, version);
    const facts: Record<string, string | number> = {};
    for (const column of columns) {
      facts[column] =
        columnType(s, version, column) === 'integer' ? s.nextRow : `v-${id}`;
    }
    await s.client.run(insertRow({ id, ...facts }));
    s.acked.set(id, facts);
    s.outcome = null;
  },
});

const read = defineAction({
  name: 'read',
  weight: 2,
  enabled: (s: World) => s.deployed.size > 0,
  sample: (s: World) => (rng) => {
    const live = [...s.deployed];
    return present(live[Math.floor(rng.next() * live.length)], 'live version');
  },
  act: async (s: World, version: number) => {
    const columns = declaredColumns(s, version);
    try {
      await s.client.query(selectColumns(['id', ...columns]));
      s.readFailure = null;
    } catch (error) {
      s.readFailure = error instanceof Error ? error.message : String(error);
    }
    s.outcome = null;
  },
});

const SAFETY_RULES = [
  [catalogOnlyGrows, 'A working table, column or index survives every change.'],
  [
    failedReconcileLeavesNoTrace,
    'An uncommitted failure leaves the catalog intact.',
  ],
  [
    tablePhaseIsAtomic,
    'PostgreSQL applies the whole table phase or none of it.',
  ],
  [
    acknowledgedRowsSurvive,
    'Every acknowledged row keeps its original values.',
  ],
  [
    deployedVersionsStaySupported,
    'Every deployed version can still read its columns.',
  ],
  [onlySafeStatementsRun, 'A reconcile issues no destructive statements.'],
  [
    successfulReconcileIsIdempotent,
    'Repeating a successful reconcile makes no changes.',
  ],
  [
    olderBuildOnlyAddsWhatItDeclares,
    'An older build adds only columns it declares and keeps every index.',
  ],
] as const;

export const reconcileWorld = defineSystem({
  name: 'db-schema-reconcile',
  args: { engine: 'postgres', mutations: [] },
  sample: () =>
    gen(
      fc.record({
        engine: fc.constantFrom<EngineName>(...SIMULATED_ENGINES),
        mutations: fc.array(mutationArb(), { minLength: 2, maxLength: 6 }),
      })
    ),
  async create(session, args: WorldArgs) {
    const world = await openWorld(args);
    session.onDispose(world.dispose);
    return world;
  },
  runtimes: [
    defineRuntime({
      default: true,
      name: 'virtual',
      create: () => virtualTimeRuntime(),
    }),
  ],
  actions: [
    reconcile,
    deploy,
    rollback,
    write,
    read,
    interrupted('failReconcileStatement', 'fail'),
    interrupted('dropReconcileConnection', 'lose-connection'),
    lostCommit,
  ],
  properties: SAFETY_RULES.map(([property]) => property),
});

const DEFINITION: Omit<SystemDefinition<World>, 'id' | 'invariants'> = {
  title: 'Deploy and roll back versions against the same schema',
  domain: 'persistence',
  sources: [
    'platform/db/db-schema-harness',
    'platform/db/db-schema-postgres-shared',
    'platform/db/db-schema-sqlite-shared',
  ],
  mechanisms: ['model-based', 'invariant', 'fault-injection'],
  simulation:
    'The production reconcilers run sequentially on in-memory SQLite or emulated PostgreSQL with statement failures, lost connections and ambiguous commits.',
  system: reconcileWorld,
  watchFaults: (world) => {
    const previous = world.outcome;
    return () => {
      const result = world.outcome === previous ? null : world.outcome;
      const sites = (kind: Fault['kind'], count: number) => {
        assert.nonNegativeInteger(count, 'reconciliation fault positions');
        return Array.from({ length: count }, (_, i) => ({
          args: [result?.version ?? 0, i + 1],
          placement: 'replace' as const,
          ...(kind === 'ambiguous-commit' && { phase: 'before-ack' as const }),
          fired:
            result?.fault.kind === kind &&
            'at' in result.fault &&
            (result.fault.at ?? 1) === i + 1,
        }));
      };
      return {
        failReconcileStatement: sites('fail', result?.statements.length ?? 0),
        dropReconcileConnection: sites(
          'lose-connection',
          result?.statements.length ?? 0
        ),
        loseReconcileCommitAnswer: sites(
          'ambiguous-commit',
          result?.commits ?? 0
        ),
      };
    };
  },
  faults: {
    failReconcileStatement: {
      fault: 'transaction-failure',
      level: 'ordinary',
      boundary: 'schema reconciliation',
      contract: 'A database can refuse a statement during reconciliation.',
    },
    dropReconcileConnection: {
      fault: 'disconnect',
      level: 'ordinary',
      boundary: 'schema reconciliation',
      contract: 'The connection can disappear before a statement completes.',
    },
    loseReconcileCommitAnswer: {
      fault: 'delayed-acknowledgement',
      level: 'ordinary',
      boundary: 'schema reconciliation',
      contract:
        'The database can commit without the caller receiving the answer.',
    },
  },
  observe: ({ engine, deployed, reconciled, acked, outcome }) => ({
    engine,
    deployed: deployed.size,
    reconciled: reconciled.size,
    rows: acked.size,
    fault: outcome?.fault.kind ?? null,
    failed: outcome?.failed ?? false,
  }),
  maxSteps: 24,
};

const STEP_INVARIANTS: readonly SystemInvariant<World>[] = SAFETY_RULES.map(
  ([property, contract]) => ({
    id: `reconcile.${property.name}`,
    property: property.name,
    contract,
    domain: 'persistence',
    guarantee: 'safety',
    scope: 'one database shared by all deployed versions',
    timing: 'step',
    severity: 'critical',
    evidence:
      'catalogs, statements and acknowledged rows before and after each operation',
    basis: 'platform/db/db-schema-harness/formal/assurance-case.json',
    needs: [],
    trust: 'proven',
  })
);

export function reconcileTarget(id: string, retry: typeof reconcileOnce) {
  return systemTarget<World>({
    ...DEFINITION,
    id,
    invariants: [...STEP_INVARIANTS, recoveryInvariant(retry)],
  });
}

export const RECONCILE_TARGET = reconcileTarget(
  'storage/reconcile',
  reconcileOnce
);

function mutationArb(): fc.Arbitrary<Mutation> {
  return fc.oneof(
    fc.record({
      kind: fc.constant('addColumn' as const),
      table: fc.nat(3),
      type: fc.constantFrom('text' as const, 'integer' as const),
      backfilled: fc.boolean(),
    }),
    fc.record({ kind: fc.constant('addTable' as const), unique: fc.boolean() }),
    fc.record({
      kind: fc.constant('retireColumn' as const),
      table: fc.nat(3),
      column: fc.nat(3),
    }),
    fc.record({
      kind: fc.constant('addIndex' as const),
      table: fc.nat(3),
      column: fc.nat(3),
    })
  );
}
