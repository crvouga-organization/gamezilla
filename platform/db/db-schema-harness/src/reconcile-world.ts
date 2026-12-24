import { present } from '@platform/assert-shared/present';
import { createEmulatesPostgresTestClient } from '@platform/db-schema-postgres-server/emulates-postgres-test-client';
import { readPostgresCatalog } from '@platform/db-schema-postgres-shared/catalog';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { readSqliteCatalog } from '@platform/db-schema-sqlite-shared/catalog';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import type {
  PostgresSqlClient,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import fc from 'fast-check';
import {
  createFaultController,
  type Fault,
  faultyClient,
} from './fault-client';
import { insertRow, selectColumns } from './probe-statements';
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

function tableNames(chain: readonly ChainVersion[]): readonly string[] {
  const last = chain.at(-1);
  return last === undefined ? [] : last.tables.map((table) => table.name);
}

async function introspectPostgres(
  client: PostgresSqlClient,
  chain: readonly ChainVersion[]
): Promise<CatalogFacts> {
  const last = present(chain.at(-1), 'last chain version');
  const catalog = await readPostgresCatalog(client, last.schema._declared);
  return toFacts(catalog.tables, catalog.indexes);
}

async function introspectSqlite(
  client: SqlClient,
  chain: readonly ChainVersion[]
): Promise<CatalogFacts> {
  const catalog = await readSqliteCatalog(client, new Set(tableNames(chain)));
  return toFacts(catalog.tables, catalog.indexes);
}

function toFacts(
  tables: ReadonlyMap<
    string,
    {
      readonly columns: readonly {
        readonly name: string;
        readonly type: string;
        readonly physical: string;
      }[];
    }
  >,
  indexes: readonly { readonly name: string; readonly invalid?: boolean }[]
): CatalogFacts {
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
    tables: out,
    indexes: new Set(
      indexes.filter((ix) => ix.invalid !== true).map((ix) => ix.name)
    ),
  };
}

export async function openWorld(args: WorldArgs): Promise<World> {
  const chain = buildChain(args.mutations);
  const controller = createFaultController();
  if (args.engine === 'postgres') {
    const bundle = await createEmulatesPostgresTestClient('dst_world');
    const base = bundle.sqlClient;
    const client = faultyClient(base, controller);
    const introspect = () => introspectPostgres(base, chain);
    return {
      engine: 'postgres',
      chain,
      controller,
      client,
      introspect,
      reconciled: new Set(),
      deployed: new Set(),
      acked: new Map(),
      dispose: () => bundle.close(),
      nextRow: 0,
      previous: { tables: new Map(), indexes: new Set() },
      outcome: null,
      secondRunStatements: null,
      readFailure: null,
    };
  }
  const base = SqlClientImplBunSqlite.openMemory();
  await base.connect();
  return {
    engine: 'sqlite',
    chain,
    controller,
    client: faultyClient(base, controller),
    introspect: () => introspectSqlite(base, chain),
    reconciled: new Set(),
    deployed: new Set(),
    acked: new Map(),
    dispose: () => base.disconnect(),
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

const faultArb: fc.Arbitrary<Fault> = fc.oneof(
  { arbitrary: fc.constant<Fault>({ kind: 'none' }), weight: 5 },
  {
    arbitrary: fc
      .integer({ min: 1, max: 14 })
      .map((at): Fault => ({ kind: 'fail', at })),
    weight: 3,
  },
  {
    arbitrary: fc
      .integer({ min: 1, max: 14 })
      .map((at): Fault => ({ kind: 'lose-connection', at })),
    weight: 1,
  },
  { arbitrary: fc.constant<Fault>({ kind: 'ambiguous-commit' }), weight: 1 }
);

const reconcile = defineAction({
  name: 'reconcile',
  weight: 6,
  sample: (s: World) =>
    gen(fc.tuple(fc.integer({ min: 0, max: s.chain.length - 1 }), faultArb)),
  act: async (s: World, version: number, fault: Fault) => {
    const before = await s.introspect();
    s.controller.arm(fault);
    let failed = false;
    try {
      await reconcileOnce(s, version);
    } catch {
      failed = true;
    }
    const statements = [...s.controller.statements];
    const committed = s.controller.committed;
    s.controller.disarm();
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
      fault,
      failed,
      committed,
      before,
      after,
      statements,
      newest: Math.max(-1, ...s.reconciled),
    };
  },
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
  actions: [reconcile, deploy, rollback, write, read],
  properties: SAFETY_RULES.map(([property]) => property),
});

export const RECONCILE_TARGET = systemTarget<World>({
  id: 'storage/reconcile',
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
  invariants: SAFETY_RULES.map(([property, contract]) => ({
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
  })),
  observe: ({ engine, deployed, reconciled, acked, outcome }) => ({
    engine,
    deployed: deployed.size,
    reconciled: reconciled.size,
    rows: acked.size,
    fault: outcome?.fault.kind ?? null,
    failed: outcome?.failed ?? false,
  }),
  maxSteps: 24,
});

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
