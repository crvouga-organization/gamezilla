import { expect, test } from 'bun:test';
import {
  bareWordsOfDdl,
  tableDdlHazards,
} from '@platform/db-schema-sqlite-shared/table-ddl-hazards';

function kinds(ddl: string): string[] {
  return tableDdlHazards(ddl).map((hazard) => hazard.kind);
}

test('a table written by reconcile and widened by it has no hazard', () => {
  expect(
    kinds(
      'CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT, n INTEGER) STRICT'
    )
  ).toEqual([]);
  expect(
    kinds(
      'CREATE TABLE "notes" ("id" TEXT PRIMARY KEY, body TEXT, title TEXT) STRICT'
    )
  ).toEqual([]);
});

test('every clause that changes what a write does is named once', () => {
  expect(
    kinds(
      `CREATE TABLE t (id TEXT PRIMARY KEY ON CONFLICT REPLACE, a TEXT DEFAULT 'x' COLLATE NOCASE CHECK(a <> ''),
       b TEXT REFERENCES u(id) ON DELETE SET DEFAULT, c TEXT GENERATED ALWAYS AS (a) STORED, d TEXT AS (a), check (b is not null))`
    )
  ).toEqual([
    'check',
    'collation',
    'conflict_clause',
    'default',
    'foreign_key',
    'generated',
  ]);
});

test('quoted names, text and comments never count as clauses', () => {
  const ddl = `CREATE TABLE t ("check" TEXT, \`default\` TEXT, [collate] TEXT, "a ""references"" b" TEXT,
    conflict TEXT, generated TEXT, on_conflict TEXT, -- CHECK (x) DEFAULT
    e TEXT /* REFERENCES u AS (1) ON CONFLICT */) STRICT`;
  expect(kinds(ddl)).toEqual([]);
  expect(bareWordsOfDdl(ddl)).toContain('CONFLICT');
  expect(bareWordsOfDdl("x 'it''s CHECK' y")).toEqual(['X', 'Y']);
});

test('text cut off inside a quote or comment hides nothing before it', () => {
  expect(kinds('CREATE TABLE t (a TEXT CHECK (a), "unterminated')).toEqual([
    'check',
  ]);
  expect(kinds('CREATE TABLE t (a TEXT DEFAULT 1 /* open')).toEqual([
    'default',
  ]);
});
