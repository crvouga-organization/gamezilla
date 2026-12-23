import { describe, expect, test } from 'bun:test';
import { postgres } from '@pkgs/db-schema-postgres-shared-ts/driver';
import { indexFingerprintName } from '@pkgs/db-schema-root-shared-ts/index-fingerprint';
import type { NotesScript } from './notes-database';
import { NOTES, notesDatabase } from './notes-database';

const BODY_INDEX = indexFingerprintName('notes', ['body'], false);
const NEWER_INDEX = indexFingerprintName('notes', ['slug'], false);

describe('another run changes an index after this run has made its plan', () => {
  test('a broken index that the other run left is rebuilt, not taken for the declared one', async () => {
    const { client, indexes, indexStatements } = notesDatabase({
      anotherRun: ({ set }) => set(BODY_INDEX, 'broken'),
    });
    await postgres(NOTES, client).reconcile();
    expect(indexes.state(BODY_INDEX)).toBe('working');
    expect(indexStatements()).toEqual(['CREATE', 'DROP', 'CREATE']);
  });

  test('an abandoned index is checked and dropped under the reconcile lock, in one transaction', async () => {
    const { client, indexStatements } = notesDatabase({
      start: { [BODY_INDEX]: 'broken' },
    });
    await postgres(NOTES, client).reconcile();
    const statements = client.calls.map(({ sql }) => sql);
    const dropAt = statements.findIndex((statement) =>
      statement.startsWith('DROP INDEX')
    );
    const [lock, check] = statements
      .slice(0, dropAt)
      .filter((statement) => !statement.startsWith('SET'))
      .slice(-2);
    expect(indexStatements()).toEqual(['DROP', 'CREATE']);
    expect(lock).toContain('pg_advisory_xact_lock');
    expect(check).toContain('pg_stat_progress_create_index');
  });

  test('a working index that the other run has built is kept, even if this run dies', async () => {
    const { client, indexes, indexStatements } = notesDatabase({
      start: { [BODY_INDEX]: 'broken' },
      anotherRun: ({ set }) => set(BODY_INDEX, 'working'),
      build: () => {
        throw new Error('connection terminated');
      },
    });
    await expect(postgres(NOTES, client).reconcile()).rejects.toThrow(
      'connection terminated'
    );
    expect(indexes.state(BODY_INDEX)).toBe('working');
    expect(indexStatements()).toEqual(['CREATE']);
  });

  test('an index that the other run is still building is waited for, not dropped', async () => {
    const { client, indexes, indexStatements } = notesDatabase({
      start: { [BODY_INDEX]: 'being built' },
      build: ({ set }) => set(BODY_INDEX, 'working'),
    });
    await postgres(NOTES, client).reconcile();
    expect(indexes.state(BODY_INDEX)).toBe('working');
    expect(indexStatements()).toEqual(['CREATE']);
  });

  test('a build of a newer version neither fails this run nor is dropped by it', async () => {
    const { client, indexes, indexStatements } = notesDatabase({
      start: { [BODY_INDEX]: 'working', [NEWER_INDEX]: 'being built' },
    });
    await postgres(NOTES, client).reconcile();
    expect(indexes.state(NEWER_INDEX)).toBe('being built');
    expect(indexStatements()).toEqual([]);
  });
});

describe('dropping an abandoned index', () => {
  test('a lock timeout while dropping an abandoned index is retried in the next round', async () => {
    let attempts = 0;
    const { client, indexes } = notesDatabase({
      start: { [BODY_INDEX]: 'broken' },
      drop: () => {
        if (++attempts === 1)
          throw Object.assign(new Error('busy'), { code: '55P03' });
      },
    });
    await postgres(NOTES, client).reconcile();
    expect(attempts).toBe(2);
    expect(indexes.state(BODY_INDEX)).toBe('working');
  });

  test('a failure other than a lock timeout while dropping an abandoned index stops the run', async () => {
    const { client } = notesDatabase({
      start: { [BODY_INDEX]: 'broken' },
      drop: () => {
        throw Object.assign(new Error('not authorized'), { code: '42501' });
      },
    });
    await expect(postgres(NOTES, client).reconcile()).rejects.toThrow(
      'not authorized'
    );
  });

  test('inside a caller transaction the abandoned index is dropped without opening another', async () => {
    const { client, indexes, indexStatements } = notesDatabase({
      start: { [BODY_INDEX]: 'broken' },
    });
    await postgres(NOTES, client, { alreadyInTransaction: true }).reconcile();
    expect(indexes.state(BODY_INDEX)).toBe('working');
    expect(indexStatements()).toEqual(['DROP', 'CREATE']);
  });
});

test('a run whose index never works stops after three rounds and names it', async () => {
  const { client, indexStatements } = notesDatabase({
    build: ({ set }) => set(BODY_INDEX, 'broken'),
  });
  await expect(postgres(NOTES, client).reconcile()).rejects.toThrow(
    `declared indexes are still missing or broken after 3 rounds: ${BODY_INDEX} on notes (body)`
  );
  expect(indexStatements().filter((verb) => verb === 'CREATE')).toHaveLength(3);
});

test('a build adds one read of the indexes, and a run with nothing to build adds none', async () => {
  const readsAfterTables = async (script: NotesScript): Promise<number> => {
    const { client } = notesDatabase({
      ...script,
      anotherRun: () => client.clear(),
    });
    await postgres(NOTES, client).reconcile();
    return client.calls.filter(({ kind }) => kind === 'query').length;
  };
  expect(await readsAfterTables({ start: { [BODY_INDEX]: 'working' } })).toBe(
    0
  );
  expect(await readsAfterTables({})).toBe(1);
});
