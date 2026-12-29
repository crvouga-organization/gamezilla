import { assert } from '@platform/assert-shared/singleton';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql, { ident } from '@platform/sql-shared/sql';
import { withoutCryptoThreads } from '@platform/storage-and-pubsub-scenarios-harness/crypto-without-threads';
import {
  type LocalDomainSchema,
  migrateLocalSchema,
} from '@platform/sync-engine-client/local-schema-migrate';
import type { MergeApplierDeps } from '@platform/sync-engine-client/merge';
import { buildSweepRequests } from '@platform/sync-engine-client/subscription-cache-keys';
import { createSweepEntry } from '@platform/sync-engine-client/subscription-pending';
import { applySweepResponses } from '@platform/sync-engine-client/subscription-runtime-sweep';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import {
  isResultQuery,
  type QueryDef,
  type QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import { DEFAULT_RETENTION_LIMITS } from '@platform/sync-engine-snapshots-client/result-retention';
import { createScopeActivity } from '@platform/sync-engine-snapshots-client/scope-activity';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import {
  extractResponses,
  validateWireQueryBatch,
} from '@platform/sync-engine-wire-client/query-wire-response';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Row, Table } from './database';
import type { AnnouncingApp, HeardLists } from './numbered-lists';
import type { Device } from './people';

export type Answer = {
  readonly status: number;
  readonly text: string;
  readonly failures: readonly string[];
};

type Lists = Readonly<Record<string, QueryDef<unknown>>>;

const DECIDES_WHAT_IS_VISIBLE = 'friendships';

export type AppOnThePhone = AnnouncingApp & {
  readonly schema: LocalDomainSchema;
  readonly envOf: (device: Device, nowMs: number) => MutationEnv;
};

const longListsOf = ({ queries }: AppOnThePhone): Lists =>
  Object.fromEntries(
    Object.entries(queries).flatMap(([name, query]) =>
      !isResultQuery(query) &&
      (query.bookmark !== undefined || name === DECIDES_WHAT_IS_VISIBLE)
        ? [[name, query]]
        : []
    )
  );

const readInFull = (lists: Lists): Lists =>
  Object.fromEntries(
    Object.entries(lists).map(([name, { bookmark: _, ...query }]) => [
      name,
      query,
    ])
  );

export type Ask = (queries: JsonValue) => Promise<Answer>;

export type PhoneImage = {
  readonly fromBookmarks: Uint8Array;
  readonly inFull: Uint8Array;
  readonly heard: HeardLists;
};

type Copy = {
  readonly app: AppOnThePhone;
  readonly db: SqlClientImplEmulatesSqlite;
  readonly lists: Lists;
};

export type Phone = {
  readonly fromBookmarks: Copy;
  readonly inFull: Copy;
  readonly heard: HeardLists;
};

export type Kept = ReadonlyMap<string, Table>;

async function openCopy(
  app: AppOnThePhone,
  lists: Lists,
  image?: Uint8Array
): Promise<Copy> {
  const db = SqlClientImplEmulatesSqlite.open({ seed: 1 });
  await db.connect();
  if (image === undefined) await migrateLocalSchema(db, app.schema);
  else db.importDatabaseBytes(image);
  return { app, db, lists };
}

export async function openPhone(
  app: AppOnThePhone,
  image?: PhoneImage
): Promise<Phone> {
  const lists = longListsOf(app);
  assert.ok(Object.keys(lists).length > 0, 'the app keeps long lists');
  return {
    fromBookmarks: await openCopy(app, lists, image?.fromBookmarks),
    inFull: await openCopy(app, readInFull(lists), image?.inFull),
    heard: image?.heard ?? new Map(),
  };
}

export function imageOfPhone({
  fromBookmarks,
  inFull,
  heard,
}: Phone): PhoneImage {
  return {
    fromBookmarks: fromBookmarks.db.exportDatabaseBytes(),
    inFull: inFull.db.exportDatabaseBytes(),
    heard,
  };
}

export async function putAway({ fromBookmarks, inFull }: Phone): Promise<void> {
  await fromBookmarks.db.disconnect();
  await inFull.db.disconnect();
}

function mergingInto(
  { app, db }: Copy,
  device: Device,
  now: () => number
): MergeApplierDeps {
  return {
    db,
    registry: {},
    bus: createTableChangeBus(),
    clientId: device.id,
    env: { ...app.envOf(device, now()), now: () => new Date(now()) },
  };
}

function failLoudly(error: unknown): never {
  throw error;
}

async function readLists(
  copy: Copy,
  device: Device,
  { ask, now }: { readonly ask: Ask; readonly now: () => number }
): Promise<Answer> {
  const { db, lists } = copy;
  const deps = mergingInto(copy, device, now);
  const entries = Object.keys(lists).map((name) =>
    createSweepEntry({ name, params: {} }, name)
  );
  const queryRegistry: QueryRegistry = lists;
  const shared = {
    db,
    queryRegistry,
    getMergeDeps: () => deps,
    ensureBusWatch: () => undefined,
    cleanScopes: new Set(entries.map(({ scope }) => scope)),
    recordSources: () => undefined,
  };
  const requests = await buildSweepRequests(shared, entries);
  const queries = requests.map(({ name, bookmark }) => ({
    name,
    params: {},
    ...(bookmark === undefined ? {} : { bookmark }),
  }));
  const answer = await ask({ queries });
  if (answer.status !== 200) return answer;
  await applySweepResponses({
    ctx: {
      ...shared,
      postQueries: () => failLoudly(new Error('each list is asked for once')),
      onError: failLoudly,
      onSynced: () => undefined,
      isRunning: () => true,
      activity: createScopeActivity(),
      pinnedScopes: () => new Set(),
      retention: DEFAULT_RETENTION_LIMITS,
    },
    active: entries,
    gens: new Map(entries.map(({ scope, generation }) => [scope, generation])),
    responses: validateWireQueryBatch(
      extractResponses(JSON.parse(answer.text)),
      entries.length
    ),
    requests,
  });
  return answer;
}

export function catchUp(
  phone: Phone,
  device: Device,
  link: { readonly ask: Ask; readonly now: () => number }
): Promise<Answer> {
  return withoutCryptoThreads(async () => {
    await readLists(phone.inFull, device, link);
    return readLists(phone.fromBookmarks, device, link);
  });
}

async function keptBy({ app, db }: Copy): Promise<Kept> {
  const tables = await Promise.all(
    app.schema.cacheTableNames.map(async (table) => {
      const rows = await db.query(sql<Row>`SELECT * FROM ${ident(table)}`);
      return [
        table,
        new Map(rows.map((row) => [String(row['id']), row])),
      ] as const;
    })
  );
  const kept: Kept = new Map(tables.filter(([, rows]) => rows.size > 0));
  assert.ok(kept.has('spaces'), 'every reader starts with a space');
  return kept;
}

export async function keptOn({ fromBookmarks, inFull }: Phone): Promise<{
  readonly fromBookmarks: Kept;
  readonly inFull: Kept;
}> {
  return {
    fromBookmarks: await keptBy(fromBookmarks),
    inFull: await keptBy(inFull),
  };
}
