import { describe, expect, test } from 'bun:test';
import { parseDirectives } from '@platform/db-migrations-shared/directives';
import { loadMigration } from '@platform/db-migrations-shared/migration';
import { splitSqlStatements } from '@platform/db-migrations-shared/statements';

describe('splitSqlStatements', () => {
  test('does not split inside strings, comments or dollar quoting', () => {
    const statements = splitSqlStatements(`
      -- a comment; with semicolon
      INSERT INTO notes (body) VALUES ('a;b');
      /* block; comment */ CREATE TABLE t (body TEXT);
      CREATE FUNCTION f() RETURNS TEXT AS $$ SELECT ';' $$ LANGUAGE sql;
    `);
    expect(statements).toHaveLength(3);
    expect(statements[0]).toContain("'a;b'");
    expect(statements[2]).toContain("$$ SELECT ';' $$");
  });
  test('handles doubled-quote escapes', () => {
    expect(
      splitSqlStatements("INSERT INTO t VALUES ('it''s; ok'); SELECT 1;")
    ).toHaveLength(2);
  });
  test('empty and comment-only files have no statements', () => {
    expect(splitSqlStatements('')).toEqual([]);
    expect(splitSqlStatements('-- only a comment\n')).toEqual([]);
  });
});

describe('directives', () => {
  test('parses transactional, phase, nolint and description', () => {
    const directive = parseDirectives(`-- db-migrations:transactional false
-- db-migrations:phase expand
-- db-migrations:nolint DS001, BC001
-- db-migrations:description add notes
CREATE TABLE notes (id TEXT PRIMARY KEY);`);
    expect(directive).toEqual({
      transactional: false,
      phase: 'expand',
      nolint: ['DS001', 'BC001'],
      description: 'add notes',
    });
  });
  test('unknown directives fail closed', () => {
    expect(() =>
      parseDirectives('-- db-migrations:transactonal false\nSELECT 1;')
    ).toThrow(/unknown directive/);
  });
  test('directives after the first statement are ignored', () => {
    expect(
      parseDirectives('SELECT 1;\n-- db-migrations:transactional false')
    ).toEqual({ transactional: true, nolint: [] });
  });
  test('loadMigration derives hash, statements and phase', () => {
    const migration = loadMigration(
      '20260101120000_create_notes.sql',
      'CREATE TABLE notes (id TEXT PRIMARY KEY);'
    );
    expect(migration.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(migration.phase).toBe('expand');
    expect(migration.directive.transactional).toBe(true);
  });
});
