import { describe, expect, test } from 'bun:test';
import { loadMigration } from '@platform/db-migrations-shared/migration';
import {
  computeStatus,
  pendingMigrations,
} from '@platform/db-migrations-shared/status';
import type { AppliedMigration } from '@platform/db-migrations-shared/types';

const first = loadMigration(
  '20260101120000_create_notes.sql',
  'CREATE TABLE notes (id TEXT PRIMARY KEY);'
);
const second = loadMigration(
  '20260102120000_add_title.sql',
  'ALTER TABLE notes ADD COLUMN title TEXT;'
);
const appliedFirst: AppliedMigration = {
  version: first.version,
  name: first.name,
  hash: first.hash,
  appliedAt: 1,
};

describe('status', () => {
  test('fresh database: everything pending, no problems', () => {
    const status = computeStatus([first, second], []);
    expect(status.entries.map((e) => e.state)).toEqual(['pending', 'pending']);
    expect(status.problems).toEqual([]);
    expect(
      pendingMigrations([first, second], []).map((m) => m.version)
    ).toEqual([first.version, second.version]);
  });
  test('applied migrations are not re-applied', () => {
    expect(
      pendingMigrations([first, second], [appliedFirst]).map((m) => m.version)
    ).toEqual([second.version]);
  });
  test('editing an applied file is dirty and blocks apply', () => {
    const edited = loadMigration(
      '20260101120000_create_notes.sql',
      'CREATE TABLE notes (id TEXT PRIMARY KEY, extra TEXT);'
    );
    expect(computeStatus([edited], [appliedFirst]).entries[0]?.state).toBe(
      'dirty'
    );
    expect(() => pendingMigrations([edited], [appliedFirst])).toThrow(/dirty/);
  });
  test('an applied version with no file is missing and blocks apply', () => {
    const ghost: AppliedMigration = {
      version: '20251231120000_old',
      name: 'old',
      hash: 'a'.repeat(64),
      appliedAt: 1,
    };
    expect(computeStatus([first], [ghost]).problems.map((p) => p.kind)).toEqual(
      ['missing']
    );
    expect(() => pendingMigrations([first], [ghost])).toThrow(/missing/);
  });
  test('a pending file older than the newest applied one is non-linear', () => {
    const status = computeStatus(
      [first, second],
      [
        {
          version: second.version,
          name: second.name,
          hash: second.hash,
          appliedAt: 1,
        },
      ]
    );
    expect(status.problems.map((p) => p.kind)).toEqual(['non-linear']);
  });
});
