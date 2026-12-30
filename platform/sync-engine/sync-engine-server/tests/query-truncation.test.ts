import { expect, test } from 'bun:test';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import type { QueryTruncation } from '@platform/sync-engine-server/run-query';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import * as z from 'zod';

const EntitySnapshotBody = z.object({
  responses: z.tuple([
    z.object({
      status: z.literal('ok'),
      tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
    }),
  ]),
});

const notes = defineQuery({
  hydrates: ['notes'],
  name: 'truncationNotes',
  limit: 2,
  params: z.object({}),
  async run(ctx) {
    return {
      notes: await ctx.db.query(sql`SELECT * FROM notes ORDER BY id`),
    };
  },
});

async function snapshotOf(rows: number) {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await db.run(sql`CREATE TABLE notes (id TEXT PRIMARY KEY, deleted_at TEXT)`);
  for (let i = 1; i <= rows; i += 1)
    await db.run(
      sql`INSERT INTO notes (id, deleted_at) VALUES (${`n${i}`}, ${null})`
    );
  const clips: QueryTruncation[] = [];
  const app = createSyncApp({
    resolveAuth: async () => ({
      actorId: 'actor',
      deviceId: 'device',
      accountId: 'acct',
      isAnon: false,
    }),
    getSql: () => db,
    queries: queryRegistry([notes]),
    mutations: mutationRegistry([]),
    now: () => 1_700_000_000_000,
    createId: () => 'id-1',
    nextCheckpoint: () => '1',
    onQueryTruncated: (clip) => clips.push(clip),
  });
  const res = await app.request('http://test/query', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({
      queries: [{ name: 'truncationNotes', params: {} }],
    }),
  });
  const {
    responses: [response],
  } = EntitySnapshotBody.parse(await res.json());
  return { ids: response.tables['notes']?.map((row) => row['id']), clips };
}

// regression: query-truncation-silent
test('a snapshot clipped to its limit is reported without its rows', async () => {
  expect(await snapshotOf(3)).toEqual({
    ids: ['n1', 'n2'],
    clips: [{ queryName: 'truncationNotes', limit: 2 }],
  });
});

test('a snapshot that exactly fills its limit is not reported', async () => {
  expect(await snapshotOf(2)).toEqual({ ids: ['n1', 'n2'], clips: [] });
});
