import { describe, expect, test } from 'bun:test';
import { lintMigration } from '@platform/db-migrations-shared/lint';
import { loadMigration } from '@platform/db-migrations-shared/migration';

function lint(
  sql: string,
  engine: 'postgres' | 'sqlite' = 'postgres',
  filename = '20260101120000_change.sql'
) {
  return lintMigration(loadMigration(filename, sql), { engine });
}
function codes(sql: string, engine: 'postgres' | 'sqlite' = 'postgres') {
  return lint(sql, engine)
    .map((d) => d.code)
    .sort();
}

describe('lint — destructive and breaking changes', () => {
  test('flags DROP TABLE, DROP COLUMN and TRUNCATE', () => {
    expect(codes('DROP TABLE notes;')).toContain('DS001');
    expect(codes('ALTER TABLE notes DROP COLUMN body;')).toContain('DS002');
    expect(codes('TRUNCATE notes;')).toContain('DS003');
  });
  test('flags NOT NULL without DEFAULT, but only warns with one', () => {
    expect(
      codes('ALTER TABLE notes ADD COLUMN title TEXT NOT NULL;')
    ).toContain('BC001');
    const warned = codes(
      "ALTER TABLE notes ADD COLUMN title TEXT NOT NULL DEFAULT 'untitled';"
    );
    expect(warned).not.toContain('BC001');
    expect(warned).toContain('DT001');
  });
  test('flags adding UNIQUE / PRIMARY KEY on an existing table', () => {
    expect(
      codes('ALTER TABLE notes ADD CONSTRAINT notes_email_key UNIQUE (email);')
    ).toContain('BC002');
    expect(codes('ALTER TABLE notes ADD PRIMARY KEY (id);')).toContain('BC002');
  });
  test('flags foreign keys and checks unless NOT VALID', () => {
    expect(
      codes(
        'ALTER TABLE notes ADD FOREIGN KEY (user_id) REFERENCES users (id);'
      )
    ).toContain('DT003');
    expect(
      codes(
        'ALTER TABLE notes ADD FOREIGN KEY (user_id) REFERENCES users (id) NOT VALID;'
      )
    ).not.toContain('DT003');
    expect(codes('ALTER TABLE notes ADD CHECK (score >= 0);')).toContain(
      'DT004'
    );
  });
  test('flags ALTER TYPE except as a warning for widening to bigint', () => {
    expect(codes('ALTER TABLE notes ALTER COLUMN score TYPE text;')).toContain(
      'DT005'
    );
    const widening = lint('ALTER TABLE notes ALTER COLUMN score TYPE bigint;');
    expect(widening.find((d) => d.code === 'DT005')?.severity).toBe('warning');
  });
  test('flags RENAME and unbounded DELETE', () => {
    expect(codes('ALTER TABLE notes RENAME TO entries;')).toContain('BC004');
    expect(codes('DELETE FROM notes;')).toContain('BC005');
    expect(codes('DELETE FROM notes WHERE id = 1;')).not.toContain('BC005');
  });
});

describe('lint — locking and transactions', () => {
  test('postgres non-concurrent CREATE INDEX warns, concurrent in a transaction errors', () => {
    expect(
      lint('CREATE INDEX idx_notes_title ON notes (title);').find(
        (d) => d.code === 'LK001'
      )?.severity
    ).toBe('warning');
    expect(
      codes(
        '-- db-migrations:transactional false\nCREATE INDEX CONCURRENTLY idx_notes_title ON notes (title);'
      )
    ).not.toContain('LK002');
    expect(
      codes('CREATE INDEX CONCURRENTLY idx_notes_title ON notes (title);')
    ).toContain('LK002');
  });
  test('sqlite rejects CONCURRENTLY', () => {
    expect(
      codes('CREATE INDEX CONCURRENTLY idx ON notes (title);', 'sqlite')
    ).toContain('LK003');
  });
  test('explicit BEGIN/COMMIT inside a file is refused', () => {
    expect(
      codes('BEGIN; CREATE TABLE t (id TEXT PRIMARY KEY); COMMIT;')
    ).toContain('TX001');
  });
});

describe('lint — phases, naming, suppression', () => {
  test('mixed expand + contract is an error', () => {
    expect(
      codes('CREATE TABLE t (id TEXT PRIMARY KEY); DROP TABLE old;')
    ).toContain('PH001');
  });
  test('declared phase must match the computed phase', () => {
    expect(
      codes(
        '-- db-migrations:phase contract\nCREATE TABLE t (id TEXT PRIMARY KEY);'
      )
    ).toContain('PH002');
  });
  test('non-snake_case DDL identifiers are errors', () => {
    expect(codes('CREATE TABLE Notes (id TEXT PRIMARY KEY);')).toContain(
      'NM001'
    );
    expect(codes('CREATE TABLE notes (id TEXT PRIMARY KEY);')).not.toContain(
      'NM001'
    );
  });
  test('nolint suppresses only the listed codes, file-wide', () => {
    const suppressed = codes(
      '-- db-migrations:nolint DS001\nDROP TABLE notes;'
    );
    expect(suppressed).not.toContain('DS001');
    expect(codes('-- db-migrations:nolint BC001\nDROP TABLE notes;')).toContain(
      'DS001'
    );
  });
  test('empty migration is an error', () => {
    expect(codes('-- nothing here\n')).toContain('EM001');
  });
  test('a clean expand migration lints clean', () => {
    expect(
      lint(
        'CREATE TABLE notes (id TEXT PRIMARY KEY); ALTER TABLE notes ADD COLUMN title TEXT;'
      )
    ).toEqual([]);
  });
});
