import {
  findColumn,
  logicalTypeMatch,
} from '@platform/db-schema-shared/compatibility';
import {
  type IntrospectedCatalog,
  MANAGED_IMPLICIT_COLUMNS,
} from '@platform/db-schema-shared/types';
import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type { World } from './reconcile-world-model';
import { versionAt } from './reconcile-world-model';
import {
  checkAcknowledgedRows,
  checkCatalogGrowth,
} from './reconcile-world-properties';

const MANAGED = Object.entries(MANAGED_IMPLICIT_COLUMNS).map(
  ([name, type]) => ({ name, type })
);

function checkSchema(
  world: World,
  version: number,
  catalog: IntrospectedCatalog
): void {
  const { tables } = versionAt(world, version);
  for (const table of tables) {
    const stored = catalog.tables.get(table.name);
    if (!stored) throw new Error(`missing table ${table.name}`);
    for (const { name, type } of [...MANAGED, ...table.columns]) {
      const column = findColumn(stored, name);
      if (!column || !logicalTypeMatch(type, column.physical, world.engine))
        throw new Error(
          `expected ${table.name}.${name} to be ${type}, found ${column?.physical ?? 'no column'}`
        );
      if (column.isPrimaryKey !== (name === 'id'))
        throw new Error(`wrong primary key on ${table.name}.${name}`);
    }
    const checkIndex = (column: string, unique: boolean) => {
      const found = catalog.indexes.some(
        (index) =>
          !index.invalid &&
          index.table === table.name &&
          index.columns.length === 1 &&
          index.columns[0] === column &&
          index.fullUniqueKey === unique
      );
      if (!found)
        throw new Error(
          `missing valid ${unique ? 'unique ' : ''}index on ${table.name}.${column}`
        );
    };
    for (const column of table.indexes) checkIndex(column, false);
    for (const column of table.uniques) checkIndex(column, true);
  }
}

export function recoveryInvariant(
  retry: (world: World, version: number) => Promise<void>
): SystemInvariant<World> {
  return {
    id: 'reconcile.retryRestoresSchemaAndRows',
    contract:
      'After faults stop, one clean retry completes the newest attempted schema and preserves every acknowledged row and value.',
    domain: 'persistence',
    guarantee: 'recovery',
    scope:
      'the newest attempted version and all rows acknowledged before or after a fault',
    timing: 'settled',
    severity: 'critical',
    evidence: 'the engine, version, retry error or missing schema or row data',
    basis: 'platform/db/db-schema-harness/tests/fault-sweep.test.ts',
    needs: [],
    trust: 'proven',
    check: async ({ surface: world }) => {
      if (world.newestInterrupted === null) return;
      const version = Math.max(world.newestInterrupted, ...world.reconciled);
      world.controller.arm({ kind: 'none' });
      try {
        await retry(world, version);
        const stored = await world.introspect();
        checkSchema(world, version, stored.catalog);
        checkCatalogGrowth(world.previous, stored);
        await checkAcknowledgedRows(world);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new BrokenContract(
          'A clean retry failed to restore the schema and acknowledged data',
          `${world.engine} v${String(version)}: ${detail}`
        );
      } finally {
        world.controller.disarm();
      }
    },
  };
}
