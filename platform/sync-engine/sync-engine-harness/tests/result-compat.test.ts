import { afterEach, expect, test } from 'bun:test';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql, { unsafe } from '@platform/sql-shared/sql';
import { setNote } from '@platform/sync-engine-harness/mutations';
import {
  authorLeaderboard,
  notesPage,
  notesTotal,
} from '@platform/sync-engine-harness/result-queries';
import type { ResultWorld } from '@platform/sync-engine-harness/result-world';
import { openResultWorld } from '@platform/sync-engine-harness/result-world';
import type { PagedFeed } from '@platform/sync-engine-results-shared/result-pages';
import { appendPage } from '@platform/sync-engine-results-shared/result-pages';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { SCHEMA_EPOCH } from '@platform/sync-engine-snapshots-client/local-schema';
import type { QueryState } from '@platform/sync-engine-snapshots-client/query-state';
import * as z from 'zod';

const openedWorlds: ResultWorld[] = [];

async function openWorld(
  ...args: Parameters<typeof openResultWorld>
): Promise<ResultWorld> {
  const world = await openResultWorld(...args);
  openedWorlds.push(world);
  return world;
}

afterEach(async () => {
  for (const world of openedWorlds.splice(0)) await world.dispose();
});

function valueOf<R>(state: QueryState<R>): R {
  if (state.availability !== 'available')
    throw new Error(`expected available, got ${state.availability}`);
  return state.value;
}

async function insertNote(w: ResultWorld, id: string, title: string) {
  const at = new Date(w.time.clock.now()).toISOString();
  await w.serverRun(
    sql`INSERT INTO notes (id, folder_id, title, body, owner_id, created_at, updated_at)
        VALUES (${id}, ${null}, ${title}, ${'body'}, ${'bob'}, ${at}, ${at})`
  );
}

test('pages of one ranking snapshot append and a page from a changed ranking restarts instead of mixing', async () => {
  const world = await openWorld();
  const w = world;
  const alice = await w.openClient({ actorId: 'alice' });
  for (const [id, title] of [
    ['n1', 'a'],
    ['n2', 'b'],
    ['n3', 'c'],
    ['n4', 'd'],
    ['n5', 'e'],
  ] as const)
    await insertNote(w, id, title);
  const first = alice.observe(notesPage, { cursor: null, size: 2 });
  await alice.settle();
  const head = valueOf(first.state());
  if (head.kind !== 'page') throw new Error('expected a page');
  let feed: PagedFeed<{ id: string; title: string }> | null = appendPage(
    null,
    head
  );
  const stable = alice.observe(notesPage, { cursor: head.next, size: 2 });
  await alice.settle();
  const second = valueOf(stable.state());
  if (second.kind !== 'page') throw new Error('expected a page');
  feed = appendPage(feed, second);
  expect(feed?.items.map((item) => item.id)).toEqual(['n1', 'n2', 'n3', 'n4']);
  await insertNote(w, 'n0', '0');
  await w.serverNotify(['user:notes-all'], ['notes']);
  const changed = alice.observe(notesPage, { cursor: second.next, size: 2 });
  await alice.settle();
  const late = valueOf(changed.state());
  expect(late.kind).toBe('restart');
  expect(appendPage(feed, late)).toBeNull();
  first.stop();
  stable.stop();
  changed.stop();
});

test('a cache clear keeps every pending mutation and replays it after the results are gone', async () => {
  const world = await openWorld();
  const w = world;
  const alice = await w.openClient({ actorId: 'alice' });
  const total = alice.observe(notesTotal, {});
  await alice.settle();
  alice.link.offline();
  await alice.mutate(setNote, { id: 'n1', body: 'kept', folderId: null });
  await alice.settle();
  expect(await alice.engine.pendingMutationCount()).toBe(1);
  await alice.engine.clearLocalData({ reason: 'cache' });
  await alice.settle();
  expect(await alice.engine.pendingMutationCount()).toBe(1);
  alice.link.online();
  alice.engine.wakeUploads();
  await alice.settle();
  await alice.engine.refreshQueries();
  await alice.settle();
  expect(await alice.engine.pendingMutationCount()).toBe(0);
  expect(valueOf(total.state())).toBe(1);
  total.stop();
});

test('a local schema upgrade drops stored results but keeps and replays the durable pending mutations', async () => {
  const world = await openWorld();
  const w = world;
  const db = SqlClientImplBunSqlite.openMemory();
  const first = await w.openClient({ actorId: 'alice', db });
  const total = first.observe(notesTotal, {});
  await first.settle();
  total.stop();
  first.link.offline();
  await first.mutate(setNote, { id: 'n1', body: 'kept', folderId: null });
  await first.settle();
  await first.suspend();
  await db.run(unsafe(`PRAGMA user_version = ${(SCHEMA_EPOCH - 1) * 1000}`));
  await db.run(unsafe('DROP TABLE sync_engine_query_snapshots'));
  const second = await w.openClient({
    actorId: 'alice',
    db,
    startOffline: true,
  });
  expect(await second.engine.pendingMutationCount()).toBe(1);
  const stored = second.observe(notesTotal, {});
  await second.settle();
  expect(stored.state().availability).toBe('not_downloaded');
  second.link.online();
  second.engine.wakeUploads();
  await second.settle();
  await second.engine.refreshQueries();
  await second.settle();
  expect(await second.engine.pendingMutationCount()).toBe(0);
  expect(valueOf(stored.state())).toBe(1);
  stored.stop();
});

test('a database shared by two identities never shows one identity the other identity result', async () => {
  const world = await openWorld();
  const w = world;
  const db = SqlClientImplBunSqlite.openMemory();
  const alice = await w.openClient({ actorId: 'alice', db });
  await insertNote(w, 'n1', 'a');
  const mine = alice.observe(authorLeaderboard, { top: 3 });
  await alice.settle();
  expect(valueOf(mine.state()).total).toBe(1);
  mine.stop();
  await alice.suspend();
  const bob = await w.openClient({ actorId: 'bob', db, startOffline: true });
  const theirs = bob.observe(authorLeaderboard, { top: 3 });
  await bob.settle();
  expect(theirs.state().availability).toBe('not_downloaded');
  theirs.stop();
});

const MOTTO_BEFORE = defineQuery({
  name: 'motto',
  result: z.object({ words: z.string() }),
  sources: ['notes'],
  entryChannel: false,
});

const MOTTO_NOW = defineQuery({
  name: 'motto',
  result: z.preprocess(
    (held) =>
      held !== null && typeof held === 'object' && 'words' in held
        ? { text: held.words }
        : held,
    z.object({ text: z.string() })
  ),
  sources: ['notes'],
  entryChannel: false,
});

// regression: older-stored-answer-shown-unconverted
test('an answer stored before an update is shown in the form the new version declares', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  const before = await openWorld({
    extension: {
      queries: { motto: MOTTO_BEFORE },
      runners: resultRunnerRegistry([
        implementQuery(MOTTO_BEFORE, { run: async () => ({ words: 'play' }) }),
      ]),
    },
  });
  const device = await before.openClient({ actorId: 'alice', db });
  const stored = device.observe(MOTTO_BEFORE, {});
  await device.settle();
  expect(valueOf(stored.state())).toEqual({ words: 'play' });
  stored.stop();
  await device.suspend();

  const now = await openWorld({
    extension: {
      queries: { motto: MOTTO_NOW },
      runners: resultRunnerRegistry([
        implementQuery(MOTTO_NOW, { run: async () => ({ text: 'play on' }) }),
      ]),
    },
  });
  const updated = await now.openClient({
    actorId: 'alice',
    db,
    startOffline: true,
  });
  const shown = updated.observe(MOTTO_NOW, {});
  await updated.settle();
  expect(valueOf(shown.state())).toEqual({ text: 'play' });
  updated.link.online();
  await updated.engine.refreshQueries();
  await updated.settle();
  expect(valueOf(shown.state())).toEqual({ text: 'play on' });
  shown.stop();
});
