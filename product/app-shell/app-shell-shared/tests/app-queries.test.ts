import { describe, expect, test } from 'bun:test';
import { analyzeIndexability } from '@platform/db-indexes-shared/indexability';
import type { SchemaIndex } from '@platform/db-indexes-shared/schema-coverage';
import { pkSchemaIndexes } from '@platform/db-indexes-shared/schema-coverage';
import {
  assertQueryRegistryIndexable,
  extractWorkload,
} from '@platform/sync-engine-shared/extract-workload';
import { APP_QUERIES } from '@product/app-shell-shared/app-queries';
import { appSchema } from '@product/app-shell-shared/app-schema';

const CATALOG_TABLES = new Set<string>(['client_config']);

function schemaIndexesFromApp(): readonly SchemaIndex[] {
  const snap = appSchema.snapshot();
  const tables = Object.keys(snap.tables).sort();
  const out: SchemaIndex[] = [...pkSchemaIndexes(tables)];
  for (const ix of snap.indexes) {
    const [table, ...columns] = ix;
    out.push({ table, columns });
  }
  for (const ix of snap.uniqueIndexes) {
    const [table, ...columns] = ix;
    out.push({ table, columns });
  }
  for (const ix of snap.partialIndexes ?? []) {
    out.push({
      table: ix.table,
      columns: ix.columns,
      predicate: ix.whereNull.map((c) => `${c} IS NULL`).join(' AND '),
    });
  }
  return out;
}

describe('APP_QUERIES indexability', () => {
  // regression: puzzle-content-document-query-unindexable
  test('every defineQuery statement is indexable (PK / schema / autoidx / catalog)', async () => {
    const schemaIndexes = schemaIndexesFromApp();
    await assertQueryRegistryIndexable(APP_QUERIES, {
      schemaIndexes,
      catalogTables: CATALOG_TABLES,
    });
  });

  test('analyze report has zero gaps and classifies every statement', async () => {
    const manifest = await extractWorkload(APP_QUERIES);
    const report = analyzeIndexability({
      manifest,
      schemaIndexes: schemaIndexesFromApp(),
      catalogTables: CATALOG_TABLES,
    });
    expect(report.gaps).toEqual([]);
    expect(report.classified).toBeGreaterThan(0);
    const stmtCount = manifest.queries.reduce(
      (n, q) => n + q.statements.length,
      0
    );
    expect(report.classified).toBe(stmtCount);
  });
});
