import type { KnownDefect } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { exampleApp } from '@pkgs/sync-engine-harness-ts/example-app-app';
import { appendNote } from '@pkgs/sync-engine-harness-ts/mutations';
import { notesAllQuery } from '@pkgs/sync-engine-harness-ts/queries';
import type { SyncApp } from '@pkgs/sync-engine-harness-ts/scenario-app';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import type { Mutation } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { queryRegistry } from '@pkgs/sync-engine-shared-ts/queries-registry';
import { SYNC_TARGET_ACTIONS } from '../src/device-actions';
import type { SyncParts } from '../src/sync-target';
import { SYNC_TARGET, syncTarget } from '../src/sync-target';
import type { SyncWorld } from '../src/sync-writes';

type Append =
  typeof appendNote extends Mutation<infer Args> ? Mutation<Args> : never;

const { pack } = exampleApp;

const withPack = (change: Partial<SyncApp['pack']>): SyncParts => ({
  app: { ...exampleApp, pack: { ...pack, ...change } },
});

const whenTheServerAppends = (run: Append['run']): SyncParts => {
  const damaged: Append = {
    ...appendNote,
    run: async (ctx, args) => {
      const onServer = ctx.env.serverNow !== undefined;
      await (onServer ? run : appendNote.run)(ctx, args);
    },
  };
  return withPack({
    mutationRegistry: {
      ...pack.mutationRegistry,
      ...mutationRegistry([damaged]),
    },
  });
};

const appliesTwice = whenTheServerAppends(async (ctx, args) => {
  await appendNote.run(ctx, args);
  await appendNote.run(ctx, args);
});

const onlySaysItApplied = whenTheServerAppends(() => Promise.resolve());

const forgetfulQuery: typeof notesAllQuery = {
  ...notesAllQuery,
  run: async (ctx, params) => {
    const { notes = [], ...others } = await notesAllQuery.run(ctx, params);
    return {
      ...others,
      notes: notes.filter(({ id }) => !String(id).startsWith('shared')),
    };
  },
};

const hidesSharedNotes = withPack({
  queryRegistry: { ...pack.queryRegistry, ...queryRegistry([forgetfulQuery]) },
});

type Place = (
  world: SyncWorld,
  args: readonly unknown[]
) => SqlClient | undefined;

const onTheDevice: Place = ({ clients }, [device]) =>
  typeof device === 'string' ? clients.get(device)?.db : undefined;

const onTheServer: Place = ({ server }) => server.db;

const OFTEN = 10;

const whileDoing = (
  name: string,
  place: Place,
  damage: Sql<unknown>
): SyncParts => ({
  actions: SYNC_TARGET_ACTIONS.map((action) =>
    action.name === name
      ? {
          ...action,
          weight: async (world) => OFTEN * (await action.weight(world)),
          act: async (world, ...args) => {
            await action.act(world, ...args);
            await place(world, args)?.run(damage);
          },
        }
      : action
  ),
});

const FAR_AHEAD = '9'.repeat(30);

const LONG_AGO = '2000-01-01T00:00:00.000Z';

type Planted = readonly (readonly [string, string, SyncParts])[];

const ON_DEVICES: Planted = [
  [
    'a device numbers its waiting writes from zero when it is hidden',
    'sync.queued-writes-have-their-own-number',
    whileDoing(
      'background',
      onTheDevice,
      sql`UPDATE sync_engine_mutations SET seq = 0 WHERE deleted_at IS NULL`
    ),
  ],
  [
    'a device queues its refused writes again when it is hidden',
    'sync.refused-write-leaves-the-queue',
    whileDoing(
      'background',
      onTheDevice,
      sql`UPDATE sync_engine_mutations SET deleted_at = NULL WHERE id IN (
        SELECT refusal.mutation_id FROM sync_engine_write_rejections AS refusal
        WHERE refusal.deleted_at IS NULL
      )`
    ),
  ],
  [
    'a device forgets how far it got with pushes when it is hidden',
    'sync.applied-pushes-only-move-forward',
    whileDoing(
      'background',
      onTheDevice,
      sql`UPDATE sync_engine_push_applied SET last_push_seq = '1' WHERE deleted_at IS NULL`
    ),
  ],
  [
    'a device takes its snapshot for an older one when it is hidden',
    'sync.snapshots-only-move-forward',
    whileDoing(
      'background',
      onTheDevice,
      sql`UPDATE sync_engine_scope_meta SET last_checkpoint = '1' WHERE deleted_at IS NULL`
    ),
  ],
  [
    'clearing the cache of a device deletes its waiting writes',
    'sync.saved-write-is-never-lost',
    whileDoing(
      'clearLocalData',
      onTheDevice,
      sql`UPDATE sync_engine_mutations SET deleted_at = ${LONG_AGO} WHERE deleted_at IS NULL`
    ),
  ],
  [
    'a device stops showing what was written on it when it is hidden',
    'sync.waiting-write-stays-visible',
    whileDoing(
      'background',
      onTheDevice,
      sql`UPDATE notes SET body = '' WHERE id LIKE 'shared-%'`
    ),
  ],
  [
    'a device files its waiting writes under another name when it is hidden, so nobody sends them',
    'sync.devices-recover-by-themselves',
    whileDoing(
      'background',
      onTheDevice,
      sql`UPDATE sync_engine_mutations SET client_id = 'nobody' WHERE deleted_at IS NULL`
    ),
  ],
  [
    'a device takes every later snapshot for an old one once it was hidden',
    'sync.healthy-devices-catch-up',
    whileDoing(
      'background',
      onTheDevice,
      sql`UPDATE sync_engine_scope_meta SET last_checkpoint = ${FAR_AHEAD} WHERE deleted_at IS NULL`
    ),
  ],
];

const ON_THE_SERVER: Planted = [
  ['the server applies a write twice', 'sync.write-counts-once', appliesTwice],
  [
    'the server forgets its decisions when it restarts',
    'sync.verdict-is-final',
    whileDoing(
      'serverRestart',
      onTheServer,
      sql`DELETE FROM sync_engine_mutations_applied
        WHERE sync_engine_mutations_applied.mutation_id <> ${''}`
    ),
  ],
  [
    'the server confirms a write and ignores it',
    'sync.saved-writes-get-one-verdict',
    onlySaysItApplied,
  ],
  [
    'the server leaves shared notes out of its answers',
    'sync.devices-agree-after-recovery',
    hidesSharedNotes,
  ],
];

const known = (planted: Planted): readonly KnownDefect[] =>
  planted.map(([name, breaks, parts]) => ({
    name,
    breaks,
    faulty: syncTarget('services/faulty-sync', parts),
    correct: SYNC_TARGET,
  }));

export const SYNC_DEVICE_DEFECTS = known(ON_DEVICES);

export const SYNC_SERVER_DEFECTS = known(ON_THE_SERVER);
