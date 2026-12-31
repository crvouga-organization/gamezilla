import { beforeAll, expect, test } from 'bun:test';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import sql from '@platform/sql-shared/sql';
import { NOTES_ALL_TOPIC } from '@platform/sync-engine-harness/topics';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { pushHost } from './push-delivery-fixture';

beforeAll(prefetchDeferred);

const row = (body: string): QueryRow => ({
  id: 'note',
  owner_id: 'alice',
  title: 'Plan',
  body,
  folder_id: null,
  space_id: null,
  created_at: new Date(0).toISOString(),
  updated_at: new Date(1).toISOString(),
  deleted_at: null,
});

const without = (column: string, image: QueryRow): QueryRow =>
  Object.fromEntries(Object.entries(image).filter(([name]) => name !== column));

async function shownAfter(image: QueryRow) {
  const host = await pushHost();
  try {
    const receive = host.listeners.get(NOTES_ALL_TOPIC);
    if (receive === undefined)
      throw new Error('The notes topic was not subscribed');
    const settle = async () => {
      for (let turn = 0; turn < 3000; turn += 1) {
        await Promise.resolve();
        if (turn % 20 === 0) host.time.clock.advance(10);
      }
    };
    receive({ pushSeq: '2', tables: ['notes'], rows: { notes: [row('old')] } });
    await settle();
    const before = host.snapshots();
    host.setSnapshot({
      status: 'ok',
      checkpoint: '3',
      hash: 'new',
      tables: { notes: [row('new')], folders: [] },
    });
    receive({ pushSeq: '3', tables: ['notes'], rows: { notes: [image] } });
    await settle();
    const [shown] = await host.db.query(
      sql<{ body: string }>`SELECT body FROM notes WHERE id = ${'note'}`
    );
    return { body: shown?.body, loads: host.snapshots() - before };
  } finally {
    await host.engine.disconnect();
    host.raw.close();
  }
}

test('a complete live message changes the note without another load', async () => {
  expect(await shownAfter(row('new'))).toEqual({ body: 'new', loads: 0 });
});

test('a server that does not know a new column yet still changes the note without another load', async () => {
  expect(await shownAfter(without('space_id', row('new')))).toEqual({
    body: 'new',
    loads: 0,
  });
});

// regression: damaged-live-message-counted-as-heard
test('a live message that names a column differently makes the device load the note', async () => {
  const renamed = { ...without('body', row('new')), body_corrupt: 'new' };
  expect(await shownAfter(renamed)).toEqual({ body: 'new', loads: 1 });
});
