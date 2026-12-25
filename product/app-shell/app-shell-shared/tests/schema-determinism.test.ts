import { describe, expect, test } from 'bun:test';
import { emitServerOperation } from '@platform/db-schema-postgres-shared/emit';
import { planClient } from '@platform/db-schema-shared/plan-client';
import { planServer } from '@platform/db-schema-shared/plan-server';
import {
  type IntrospectedCatalog,
  MANAGED_IMPLICIT_COLUMNS,
} from '@platform/db-schema-shared/types';
import { emitClientOperation } from '@platform/db-schema-sqlite-shared/emit';
import { findNondeterministicSql } from '@platform/sql-client-shared/agnostic-sql';
import { appSchema } from '@product/app-shell-shared/app-schema';

const EMPTY: IntrospectedCatalog = {
  tables: new Map(),
  indexes: [],
  allTableNames: new Set(),
};

function serverStatements(): readonly string[] {
  const plan = planServer(appSchema._declared, EMPTY);
  if (!plan.ok) throw new Error('the declared schema does not plan');
  return plan.operations.map((operation) => emitServerOperation(operation).sql);
}

function clientStatements(): readonly string[] {
  const plan = planClient(appSchema._declared, EMPTY);
  if (!plan.ok) throw new Error('the declared schema does not plan');
  return plan.operations.map((operation) => emitClientOperation(operation).sql);
}

describe('the declared schema leaves every application-owned value to the application', () => {
  for (const [name, statements] of [
    ['Postgres', serverStatements],
    ['SQLite', clientStatements],
  ] as const) {
    test(`${name} DDL has no default, trigger, generated column or sequence`, () => {
      const ddl = statements();
      expect(ddl.length).toBeGreaterThan(0);
      for (const statement of ddl) {
        expect(findNondeterministicSql(statement)).toBeNull();
        expect(statement).not.toMatch(/\bdefault\b/i);
        expect(statement).not.toMatch(/\bgenerated\b/i);
        expect(statement).not.toMatch(/\bautoincrement\b/i);
        expect(statement).not.toMatch(/\btrigger\b/i);
      }
    });
  }

  test('the engine-owned key is text, never a database-counted integer', () => {
    expect(MANAGED_IMPLICIT_COLUMNS.id).toBe('text');
  });
});
