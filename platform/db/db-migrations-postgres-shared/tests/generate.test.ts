import { describe, expect, test } from 'bun:test';
import { planAndRenderPostgresMigration } from '@platform/db-migrations-postgres-shared/generate';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type { IntrospectedCatalog } from '@platform/db-schema-shared/types';

const EMPTY_CATALOG: IntrospectedCatalog = {
  tables: new Map(),
  indexes: [],
  allTableNames: new Set(),
};

describe('planAndRenderPostgresMigration', () => {
  test('marks index migrations non-transactional and emits CONCURRENTLY', () => {
    const schema = registerTables([
      defineTable({
        domain: 'notes',
        name: 'notes',
        columns: { title: 'text' },
        indexes: [['title']],
      }),
    ]);
    const migration = planAndRenderPostgresMigration(
      schema._declared,
      EMPTY_CATALOG,
      {
        version: '20260101120000',
        name: 'create_notes',
      }
    );
    expect(migration.directive.transactional).toBe(false);
    expect(
      migration.statements.some((s) => s.includes('CREATE INDEX CONCURRENTLY'))
    ).toBe(true);
  });

  test('table-only plans stay transactional', () => {
    const schema = registerTables([
      defineTable({
        domain: 'notes',
        name: 'notes',
        columns: { title: 'text' },
      }),
    ]);
    const migration = planAndRenderPostgresMigration(
      schema._declared,
      EMPTY_CATALOG,
      {
        version: '20260101120000',
        name: 'create_notes',
      }
    );
    expect(migration.directive.transactional).toBe(true);
    expect(migration.statements.every((s) => !s.includes('CONCURRENTLY'))).toBe(
      true
    );
  });
});
