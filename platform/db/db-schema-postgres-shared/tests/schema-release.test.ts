import { describe, expect, test } from 'bun:test';
import { postgres } from '@platform/db-schema-postgres-shared/driver';
import {
  atSchemaRelease,
  expansionComments,
  expansionMetadata,
} from '@platform/db-schema-postgres-shared/schema-release';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { asSchemaIdent } from '@platform/db-schema-shared/index-fingerprint';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { NOTES } from './notes-database';
import { COPIED_NOTES, releasableNotes } from './releasable-notes';

const CAPTION_TAG = 'db-schema:expand:notes:caption:text:2:body';

describe('schema releases', () => {
  test('only a positive whole release number is accepted', () => {
    for (const release of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])
      expect(() => atSchemaRelease(NOTES, release)).toThrow(
        'Expected a positive schema release'
      );
  });

  test('a release is stamped on a frozen copy and leaves the schema unchanged', () => {
    const released = atSchemaRelease(NOTES, 3);
    expect(released._declared.release).toBe(3);
    expect(Object.isFrozen(released._declared)).toBe(true);
    expect(released.snapshot()).toEqual(NOTES.snapshot());
    expect(NOTES._declared.release).toBeUndefined();
  });

  test('a backfill may read a live column but not one retired in the same release', () => {
    const live = registerTables([
      defineTable({
        domain: 'notes',
        name: 'notes',
        columns: {
          body: 'text',
          caption: { type: 'text', backfill: { from: 'body' } },
        },
      }),
    ]);
    expect(atSchemaRelease(live, 2)._declared.release).toBe(2);
    const retired = registerTables([
      defineTable({
        domain: 'notes',
        name: 'notes',
        columns: { caption: { type: 'text', renamedFrom: 'body' } },
        retiredColumns: [{ name: 'body', type: 'text', note: 'old writer' }],
      }),
    ]);
    expect(() => atSchemaRelease(retired, 2)).toThrow(
      'notes.caption requires a live source during expansion: body'
    );
  });
});

describe('expansion markers', () => {
  test('a later release marks its column so the previous release still reconciles', async () => {
    const { client, tags } = releasableNotes();
    const old = atSchemaRelease(NOTES, 1);
    await postgres(atSchemaRelease(COPIED_NOTES, 2), client, {
      indexPhase: 'skip',
    }).reconcile();
    expect(Object.fromEntries(tags)).toEqual({ caption: CAPTION_TAG });

    client.clear();
    await postgres(old, client, { indexPhase: 'skip' }).reconcile();
    expect(
      client.runCalls.filter(({ sql }) => /^(ALTER|COMMENT)/.test(sql))
    ).toEqual([]);

    tags.clear();
    await expect(
      postgres(old, client, { indexPhase: 'skip' }).reconcile()
    ).rejects.toThrow('not declared');
  });
});

describe('marker statements', () => {
  test('a new table marks declared columns but not implicit ones', () => {
    const { _declared } = atSchemaRelease(COPIED_NOTES, 2);
    const column = (name: string) => ({
      name: asSchemaIdent(name),
      type: 'text' as const,
      isPrimaryKey: name === 'id',
    });
    const comments = expansionComments(
      [
        {
          kind: 'create_table',
          table: asSchemaIdent('notes'),
          columns: ['id', 'body', 'caption'].map(column),
        },
        {
          kind: 'drop_not_null',
          table: asSchemaIdent('notes'),
          column: asSchemaIdent('slug'),
        },
      ],
      _declared
    );
    expect(comments.map(({ sql }) => sql)).toEqual([
      "COMMENT ON COLUMN notes.body IS 'db-schema:expand:notes:body:text:2:'",
      `COMMENT ON COLUMN notes.caption IS '${CAPTION_TAG}'`,
    ]);
  });

  test('an unversioned schema writes no markers', () => {
    expect(
      expansionComments(
        [
          {
            kind: 'add_column',
            table: asSchemaIdent('notes'),
            column: asSchemaIdent('caption'),
            type: 'text',
          },
        ],
        COPIED_NOTES._declared
      )
    ).toEqual([]);
  });

  test('a physical type that could escape the comment is refused', () => {
    expect(() =>
      expansionComments(
        [
          {
            kind: 'add_column',
            table: asSchemaIdent('notes'),
            column: asSchemaIdent('caption'),
            type: 'text',
            physicalPostgres: "text'; DROP TABLE notes",
          },
        ],
        atSchemaRelease(COPIED_NOTES, 2)._declared
      )
    ).toThrow('Invalid expansion marker');
  });
});

describe('marker metadata', () => {
  test('metadata is read only from a marker that matches its own column', () => {
    const read = (expansion_tag: string | null) =>
      expansionMetadata({
        table_name: 'notes',
        column_name: 'caption',
        udt_name: 'text',
        expansion_tag,
      });
    expect(read(CAPTION_TAG)).toEqual({
      addedInRelease: 2,
      copySource: 'body',
    });
    expect(read('db-schema:expand:notes:caption:text:2:')).toEqual({
      addedInRelease: 2,
    });
    for (const tag of [
      null,
      '',
      'a comment written by a person',
      'db-schema:expand:notes:caption:text:0:body',
      'db-schema:expand:notes:caption:text:1.5:body',
      'db-schema:expand:notes:caption:text:02:body',
      'db-schema:expand:notes:caption:text:2:Body',
      'db-schema:expand:notes:caption:int4:2:body',
      'db-schema:expand:notes:slug:text:2:body',
      'db-schema:expand:other:caption:text:2:body',
      `${CAPTION_TAG}:extra`,
    ])
      expect(read(tag)).toEqual({});
  });
});
