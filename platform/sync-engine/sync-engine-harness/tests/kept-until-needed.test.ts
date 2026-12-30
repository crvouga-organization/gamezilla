import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { setNote } from '@platform/sync-engine-harness/mutations';
import {
  ensureProfileEmpty,
  setProfileUsername,
} from '@platform/sync-engine-harness/profile-mutations';
import { ownProfileQuery } from '@platform/sync-engine-harness/queries';
import { openResultWorld } from '@platform/sync-engine-harness/result-world';
import type { Mutation } from '@platform/sync-engine-shared/mutations-types';
import { createServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';

const ownOnly = <A>(mutation: Mutation<A>): Mutation<A> => ({
  ...mutation,
  concerns: 'owner',
});

const names = ownOnly(setProfileUsername);
const starts = ownOnly(ensureProfileEmpty);

async function newOwner(options: { readonly startOffline?: boolean } = {}) {
  const world = await openResultWorld({
    extension: {
      mutations: { [names.name]: names, [starts.name]: starts },
      queries: {
        [ownProfileQuery.name]: { ...ownProfileQuery, heldByNewOwner: true },
      },
    },
  });
  const demand = createServerDemand();
  const reasons: string[] = [];
  demand.onNeeded((reason) => reasons.push(reason));
  const alice = await world.openClient({
    actorId: 'alice',
    serverDemand: demand,
    reconcileIntervalMs: 30_000,
    sessionQueries: [{ name: ownProfileQuery.name, params: {} }],
    ...options,
  });
  const pass = async (ms: number) => {
    for (let waited = 0; waited < ms; waited += 10_000) {
      world.time.clock.advance(10_000);
      await alice.settle();
    }
  };
  const onServer = () =>
    world.server.db.query(
      sql<{ id: string; username: string }>`SELECT id, username FROM profile`
    );
  return { alice, demand, onServer, pass, reasons, world };
}

test('a new owner works for a day without the server hearing of them', async () => {
  const { alice, onServer, pass, reasons, world } = await newOwner();
  await alice.engine.waitForFirstSync();
  await alice.mutate(starts, {});
  await alice.mutate(names, { username: 'Ada' });
  await pass(24 * 60 * 60 * 1000);
  expect(alice.link.queryLog()).toEqual([]);
  expect(await onServer()).toEqual([]);
  expect(reasons).toEqual([]);
  expect(await alice.engine.pendingMutationCount()).toBe(2);
  expect(alice.engine.status.getSnapshot()).toMatchObject({
    connection: 'idle',
    online: true,
    hasSynced: false,
  });
  const own = await alice.db.query(
    sql<{ username: string }>`SELECT username FROM profile`
  );
  expect(own).toEqual([{ username: 'Ada' }]);
  await world.dispose();
});

test('everything kept is shared once when anything needs the server', async () => {
  const { alice, demand, onServer, pass, world } = await newOwner();
  await alice.mutate(starts, {});
  await alice.mutate(names, { username: 'Ada' });
  await pass(60_000);
  demand.need('sign-in');
  await pass(60_000);
  expect(await onServer()).toEqual([{ id: 'alice', username: 'Ada' }]);
  expect(await alice.engine.pendingMutationCount()).toBe(0);
  expect(alice.engine.status.getSnapshot()).toMatchObject({
    connection: 'connected',
    hasSynced: true,
  });
  const received = await world.server.db.query(
    sql<{ n: number }>`SELECT COUNT(*) AS n FROM sync_engine_mutations_applied`
  );
  expect(Number(received[0]?.n)).toBe(2);
  await world.dispose();
});

test('a change others need takes everything kept with it, in the order it was made', async () => {
  const { alice, onServer, pass, reasons, world } = await newOwner();
  await alice.mutate(names, { username: 'Ada' });
  await pass(60_000);
  await alice.mutate(setNote, {
    id: 'plan',
    folderId: null,
    title: 'Plan',
    body: 'meet at noon',
  });
  await pass(60_000);
  expect(reasons).toEqual(['change:setNote']);
  expect(await onServer()).toEqual([{ id: 'alice', username: 'Ada' }]);
  const notes = await world.server.db.query(
    sql<{ body: string }>`SELECT body FROM notes`
  );
  expect(notes).toEqual([{ body: 'meet at noon' }]);
  await world.dispose();
});

test('needing the server without a connection waits for one and loses nothing', async () => {
  const { alice, demand, onServer, pass, world } = await newOwner({
    startOffline: true,
  });
  await alice.engine.waitForFirstSync();
  await alice.mutate(names, { username: 'Ada' });
  demand.need('sign-in');
  await pass(60_000);
  expect(await onServer()).toEqual([]);
  alice.link.online();
  await pass(120_000);
  expect(await onServer()).toEqual([{ id: 'alice', username: 'Ada' }]);
  await world.dispose();
});
