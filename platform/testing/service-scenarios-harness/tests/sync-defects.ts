import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import { SYNC_TARGET_ACTIONS } from '@platform/sync-engine-harness/device-actions';
import { exampleApp } from '@platform/sync-engine-harness/example-app-app';
import type { SyncParts } from '@platform/sync-engine-harness/example-app-system';
import { appendNote } from '@platform/sync-engine-harness/mutations';
import { notesAllQuery } from '@platform/sync-engine-harness/queries';
import type { SyncApp } from '@platform/sync-engine-harness/scenario-app';
import type { SyncWorld } from '@platform/sync-engine-harness/sync-writes';
import {
  SYNC_TARGET,
  syncDefinition,
} from '@platform/sync-engine-harness/system';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import type { Mutation } from '@platform/sync-engine-shared/mutations-types';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';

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

const rightAfter = (
  name: string,
  change: (world: SyncWorld, args: readonly unknown[]) => unknown
): SyncParts => ({
  actions: SYNC_TARGET_ACTIONS.map((action) =>
    action.name === name
      ? {
          ...action,
          weight: async (world) => OFTEN * (await action.weight(world)),
          act: async (world, ...args) => {
            await action.act(world, ...args);
            await change(world, args);
          },
        }
      : action
  ),
});

const whileDoing = (
  name: string,
  place: Place,
  damage: Sql<unknown>
): SyncParts =>
  rightAfter(name, (world, args) => place(world, args)?.run(damage));

const NOTHING_NEW = { status: 'not_modified' } as const;

const takesItselfForCurrent = (when: 'returning' | 'staying'): SyncParts =>
  rightAfter('background', ({ clients }, [device]) => {
    const client = clients.get(String(device));
    if (client === undefined) return;
    const { http, lifecycle } = client;
    const { postQueries } = http;
    const state = { hasJustReturned: false };
    lifecycle.lifecycle.subscribe((event) => {
      state.hasJustReturned = event === 'foreground';
    });
    const read: typeof postQueries = (requests) => {
      const now = state.hasJustReturned ? 'returning' : 'staying';
      state.hasJustReturned = false;
      return now === when
        ? Promise.resolve(requests.map(() => NOTHING_NEW))
        : postQueries(requests);
    };
    Object.assign(http, { postQueries: read });
  });

const LONG_AGO = '2000-01-01T00:00:00.000Z';

const FAR_AHEAD = '9'.repeat(30);

const takesItselfForAheadOfEverything = rightAfter(
  'background',
  async ({ clients }, [device]) => {
    const client = clients.get(String(device));
    if (client === undefined) return;
    Object.assign(client.http, {
      postQueries: (requests: readonly unknown[]) =>
        Promise.resolve(requests.map(() => NOTHING_NEW)),
    });
    await client.db.run(
      sql`UPDATE sync_engine_scope_meta SET last_checkpoint = ${FAR_AHEAD} WHERE deleted_at IS NULL`
    );
  }
);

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
    'a device brings back an older text when it is hidden',
    'sync.shown-text-never-goes-back',
    whileDoing(
      'background',
      onTheDevice,
      sql`UPDATE notes SET body = substr(body, 1, instr(body, '>')) WHERE id LIKE 'shared-%'`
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
    'a device takes itself for ahead of every push once it was hidden, and its questions for answered',
    'sync.healthy-devices-catch-up',
    takesItselfForAheadOfEverything,
  ],
  [
    'a device forgets on its return what it was told while it was hidden',
    'sync.returning-shows-what-changed',
    takesItselfForCurrent('returning'),
  ],
  [
    'a device that was hidden once asks only on its return, and otherwise takes its notices for complete',
    'sync.lost-notice-is-made-up-for',
    takesItselfForCurrent('staying'),
  ],
];

const numbersOnlyWhatItSends = withPack({
  announceThrough: (channel) => {
    const sent = new Map<string, bigint>();
    return {
      ...channel,
      publish: (topic, data) => {
        const before = sent.get(topic);
        const number =
          before === undefined ? BigInt(Object(data).pushSeq) : before + 1n;
        sent.set(topic, number);
        return channel.publish(topic, {
          ...Object(data),
          pushSeq: String(number),
        });
      },
    };
  },
});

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
  [
    'the server numbers a notice only when it sends it, so that a lost one leaves no gap',
    'sync.lost-notice-is-made-up-for',
    numbersOnlyWhatItSends,
  ],
];

const known = (planted: Planted): readonly KnownDefect[] =>
  planted.map(([name, breaks, parts]) => ({
    name,
    breaks,
    faulty: systemTarget(syncDefinition('services/faulty-sync', parts)),
    correct: SYNC_TARGET,
  }));

export const SYNC_DEVICE_DEFECTS = known(ON_DEVICES);

export const SYNC_SERVER_DEFECTS = known(ON_THE_SERVER);
