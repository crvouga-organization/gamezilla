import { describe, expect, test } from 'bun:test';
import {
  formatMigrationFilename,
  nextVersion,
  parseMigrationFilename,
} from '@platform/db-migrations-shared/filename';
import {
  buildManifest,
  migrationHash,
  parseManifest,
  serializeManifest,
  verifyManifest,
} from '@platform/db-migrations-shared/hash';

const files = [
  {
    filename: '20260101120000_create_notes.sql',
    version: '20260101120000',
    name: 'create_notes',
    contents: 'CREATE TABLE notes (id TEXT PRIMARY KEY);\n',
  },
  {
    filename: '20260102120000_add_title.sql',
    version: '20260102120000',
    name: 'add_title',
    contents: 'ALTER TABLE notes ADD COLUMN title TEXT;\n',
  },
];

describe('filenames', () => {
  test('parses and formats round-trip', () => {
    expect(parseMigrationFilename('20260101120000_create_notes.sql')).toEqual({
      version: '20260101120000',
      name: 'create_notes',
    });
    expect(formatMigrationFilename('20260101120000', 'create_notes')).toBe(
      '20260101120000_create_notes.sql'
    );
  });
  test('rejects non-timestamp, camelCase and double-underscore names', () => {
    expect(() => parseMigrationFilename('create_notes.sql')).toThrow();
    expect(() =>
      parseMigrationFilename('2026010112000_create_notes.sql')
    ).toThrow();
    expect(() =>
      parseMigrationFilename('20260101120000_createNotes.sql')
    ).toThrow();
    expect(() =>
      parseMigrationFilename('20260101120000_create__notes.sql')
    ).toThrow();
  });
  test('nextVersion stays strictly ahead of existing versions', () => {
    expect(nextVersion(Date.parse('2026-01-01T12:00:00Z'), [])).toBe(
      '20260101120000'
    );
    expect(
      nextVersion(Date.parse('2026-01-01T12:00:00Z'), ['20260101120000'])
    ).toBe('20260101120001');
  });
});

describe('manifest (atlas.sum equivalent)', () => {
  test('round-trips and verifies', () => {
    const manifest = buildManifest(files);
    expect(parseManifest(serializeManifest(manifest))).toEqual(manifest);
    expect(verifyManifest(files, manifest).ok).toBe(true);
  });
  test('hashing is byte-exact: a whitespace edit is dirty', () => {
    expect(migrationHash('CREATE TABLE t (id TEXT);\n')).not.toBe(
      migrationHash('CREATE TABLE t (id TEXT);')
    );
  });
  test('editing an applied file fails verification', () => {
    const manifest = buildManifest(files);
    const edited = [
      {
        ...(files[0] as (typeof files)[number]),
        contents: 'CREATE TABLE notes (id TEXT PRIMARY KEY, extra TEXT);\n',
      },
    ];
    expect(verifyManifest(edited, manifest).ok).toBe(false);
  });
  test('deleting a file or adding an unlisted file fails verification', () => {
    const manifest = buildManifest(files);
    expect(
      verifyManifest([files[0] as (typeof files)[number]], manifest).ok
    ).toBe(false);
    expect(
      verifyManifest(
        [
          ...files,
          {
            filename: '20260103120000_extra.sql',
            version: '20260103120000',
            name: 'extra',
            contents: 'SELECT 1;\n',
          },
        ],
        manifest
      ).ok
    ).toBe(false);
  });
  test('tampered digest is rejected at parse time', () => {
    const text = serializeManifest(buildManifest(files)).replace(
      /digest [0-9a-f]{64}/,
      'digest 0000000000000000000000000000000000000000000000000000000000000000'
    );
    expect(() => parseManifest(text)).toThrow(/digest/);
  });
  test('duplicate versions are refused', () => {
    expect(() =>
      buildManifest([
        files[0] as (typeof files)[number],
        files[0] as (typeof files)[number],
      ])
    ).toThrow(/duplicate/);
  });
});
