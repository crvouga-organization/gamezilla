import { describe, expect, test } from 'bun:test';
import { planAndRenderSqliteMigration } from '@platform/db-migrations-sqlite-shared/generate';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type { IntrospectedCatalog } from '@platform/db-schema-shared/types';

const EMPTY_CATALOG: IntrospectedCatalog = {
  tables: new Map(),
  indexes: [],
  allTableNames: new Set(),
};

describe('planAndRenderSqliteMigration', () => {
  test('renders a declarative plan as a versioned, lint-clean migration', () => {
    const schema = registerTables([
      defineTable({
        domain: 'notes',
        name: 'notes',
        columns: { title: 'text', score: 'integer' },
        indexes: [['title']],
      }),
    ]);
    const migration = planAndRenderSqliteMigration(
      schema._declared,
      EMPTY_CATALOG,
      {
        version: '20260101120000',
        name: 'create_notes',
      }
    );
    expect(migration.filename).toBe('20260101120000_create_notes.sql');
    expect(migration.directive.transactional).toBe(true);
    expect(migration.statements.some((s) => s.includes('CREATE TABLE'))).toBe(
      true
    );
    expect(migration.statements.some((s) => s.includes('CREATE INDEX'))).toBe(
      true
    );
    expect(migration.phase).toBe('expand');
  });
});
