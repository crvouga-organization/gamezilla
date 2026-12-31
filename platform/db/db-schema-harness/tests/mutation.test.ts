import { describe, expect, test } from 'bun:test';
import { type Mutant, runMutant } from '@platform/db-schema-harness/mutants';

const conformance = {
  file: 'conformance.test.ts',
  pattern: 'production planner',
};
const negative = { file: 'negative-space.test.ts', pattern: '.' };
const simulation = {
  file: 'fault-sweep.test.ts',
  pattern: 'never leaves a half-applied',
};

const indexRaces = {
  file: '../../db-schema-postgres-shared/tests/index-races.test.ts',
  pattern: '.',
};

const foreignShapes = {
  file: '../../db-schema-shared/tests/catalog-hazards.test.ts',
  pattern: '.',
};
const sqliteShapes = {
  file: '../../db-schema-sqlite-harness/tests/catalog-hazards.test.ts',
  pattern: '.',
};
const postgresShapes = {
  file: '../../db-schema-postgres-shared/tests/catalog-hazards.test.ts',
  pattern: '.',
};

const MUTANTS: readonly Mutant[] = [
  {
    id: 'trust-unique-index-name',
    package: '@platform/db-schema-shared',
    file: 'compatibility.ts',
    search: 'ix.fullUniqueKey === true &&',
    replace: '',
    killedBy: [negative],
  },
  {
    id: 'trust-id-without-primary-key',
    package: '@platform/db-schema-shared',
    file: 'compatibility.ts',
    search: "if (col.isPrimaryKey !== (col.name === 'id')) {",
    replace: 'if (Boolean(0)) {',
    killedBy: [negative],
  },
  {
    id: 'allow-unique-on-existing-table',
    package: '@platform/db-schema-shared',
    file: 'plan-server.ts',
    search: '    ...uniqueIndexDrift(declared, catalog),\n',
    replace: '',
    killedBy: [conformance, negative],
  },
  {
    id: 'drop-valid-indexes',
    package: '@platform/db-schema-shared',
    file: 'plan-server.ts',
    search: 'if (branded === null || ix.invalid !== true) continue;',
    replace: 'if (branded === null) continue;',
    killedBy: [conformance, negative],
  },
  {
    id: 'tolerate-type-change',
    package: '@platform/db-schema-shared',
    file: 'compatibility.ts',
    search:
      'if (!logicalTypeMatch(expected.type, col.physical, mode, expected)) {',
    replace: 'if (Boolean(0)) {',
    killedBy: [conformance, negative],
  },
  {
    id: 'seal-unique-on-existing-table',
    package: '@platform/db-schema-shared',
    file: 'simulate-plan.ts',
    search: 'if (unique && !work.createdTables.has(op.table)) {',
    replace: 'if (Boolean(0)) {',
    killedBy: [negative],
  },
  {
    id: 'seal-widening-any-column',
    package: '@platform/db-schema-shared',
    file: 'simulate-plan.ts',
    search:
      "if (col.type !== 'integer' || !['int2', 'int4'].includes(physical)) {",
    replace: 'if (Boolean(0)) {',
    killedBy: [negative],
  },
  {
    id: 'sqlite-without-transaction',
    package: '@platform/db-schema-sqlite-shared',
    file: 'driver.ts',
    search:
      'const declared = schema._declared;\n      await client.transaction(async (tx) => {',
    replace:
      'const declared = schema._declared;\n      await (async (fn: (tx: typeof client) => Promise<void>) => fn(client))(async (tx) => {',
    killedBy: [simulation],
  },
  {
    id: 'drop-an-index-without-looking-again',
    package: '@platform/db-schema-postgres-shared',
    file: 'driver.ts',
    search:
      '      await isAbandonedPostgresIndex(\n        { query: (q) => tx.query(q), dbScope: client.dbScope },\n        op.name\n      )',
    replace: '      true',
    killedBy: [indexRaces],
  },
  {
    id: 'succeed-without-every-declared-index',
    package: '@platform/db-schema-postgres-shared',
    file: 'driver.ts',
    search: 'if (missing.length > 0) {',
    replace: 'if (Boolean(0)) {',
    killedBy: [indexRaces],
  },
  {
    id: 'server-ignores-what-it-did-not-create',
    package: '@platform/db-schema-shared',
    file: 'plan-server.ts',
    search: '    ...catalogHazardDrift(declared, catalog),\n',
    replace: '',
    killedBy: [foreignShapes],
  },
  {
    id: 'client-ignores-what-it-did-not-create',
    package: '@platform/db-schema-shared',
    file: 'plan-client.ts',
    search: '    ...catalogHazardDrift(declared, catalog),\n',
    replace: '',
    killedBy: [foreignShapes],
  },
  {
    id: 'trust-plain-index-name-that-enforces-uniqueness',
    package: '@platform/db-schema-shared',
    file: 'catalog-hazards.ts',
    search: 'if (ix.unique === true && declaredTables.has(ix.table)) {',
    replace: 'if (Boolean(0)) {',
    killedBy: [foreignShapes],
  },
  {
    id: 'trust-plain-index-definition-by-name',
    package: '@platform/db-schema-shared',
    file: 'catalog-hazards.ts',
    search: 'if (want === undefined || matchesItsName(ix, want)) continue;',
    replace: 'if (Boolean(1)) continue;',
    killedBy: [foreignShapes],
  },
  {
    id: 'preserve-required-column-nobody-writes',
    package: '@platform/db-schema-shared',
    file: 'compatibility.ts',
    search: 'if (col.nullable || col.isPrimaryKey) return;',
    replace: 'if (Boolean(1)) return;',
    killedBy: [foreignShapes],
  },
  {
    id: 'sqlite-commits-without-looking-again',
    package: '@platform/db-schema-sqlite-shared',
    file: 'driver.ts',
    search:
      '        assertReachedDeclaredSchema(schema, await readSqliteCatalog(tx, owned));\n',
    replace: '',
    killedBy: [sqliteShapes],
  },
  {
    id: 'sqlite-runs-any-statement',
    package: '@platform/db-schema-sqlite-shared',
    file: 'emit.ts',
    search:
      'if (PERMITTED_CLIENT_SQL.some((shape) => shape.test(statementSql))) return;',
    replace: 'if (Boolean(1)) return;',
    killedBy: [sqliteShapes],
  },
  {
    id: 'sqlite-skips-table-definitions',
    package: '@platform/db-schema-sqlite-shared',
    file: 'catalog.ts',
    search: "add(row.table_name, tableDdlHazards(row.ddl ?? ''));",
    replace: '',
    killedBy: [sqliteShapes],
  },
  {
    id: 'postgres-commits-without-looking-again',
    package: '@platform/db-schema-postgres-shared',
    file: 'driver.ts',
    search: '    assertReachedDeclaredTables(declared, reached);\n',
    replace: '',
    killedBy: [postgresShapes],
  },
  {
    id: 'postgres-skips-foreign-relations',
    package: '@platform/db-schema-postgres-shared',
    file: 'catalog.ts',
    search: '      ...(relationHazards.get(name) ?? []),\n',
    replace: '',
    killedBy: [postgresShapes],
  },
];

describe('removing a safety check makes verification fail', () => {
  for (const mutant of MUTANTS) {
    test(`mutant ${mutant.id} is killed`, () => {
      const run = runMutant(mutant);
      expect({ id: mutant.id, killed: run.killed }).toEqual({
        id: mutant.id,
        killed: true,
      });
    }, 180_000);
  }
});
