import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  readBookmarkToken,
  tokenAlone,
  tokenNaming,
} from '@platform/sync-engine-shared/bookmark';
import {
  canonicalJson,
  sha256Hex,
} from '@platform/sync-engine-shared/canonical';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import type {
  QueryContract,
  QueryDef,
} from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import { localQueryDb } from '@platform/sync-engine-snapshots-client/local-scope-hash';
import {
  describeQueryStatements,
  queryCodeOf,
} from '@platform/sync-engine-snapshots-client/query-statements';
import { prefetchTableShapes } from './merge-upsert';
import { hasUnprovenRows } from './optimistic-peer-rows';

const BETWEEN = '|';

type BookmarkedList = {
  readonly db: SqlClient;
  readonly query: QueryContract | undefined;
  readonly params: Readonly<Record<string, unknown>>;
  readonly env: MutationEnv;
};

async function contentsCodeOf(
  { db, env }: BookmarkedList,
  query: QueryDef<unknown>
): Promise<string | null> {
  await describeQueryStatements(query);
  const code = queryCodeOf(query);
  if (code === null) return null;
  const shapes = await prefetchTableShapes(db, query.hydrates);
  const { accountId, actorId, deviceId, isAnon } = env;
  return sha256Hex(
    canonicalJson([
      code,
      [accountId, actorId, deviceId, isAnon],
      [...shapes]
        .map(([table, { columns }]) => [table, [...columns].sort()])
        .sort(),
    ])
  );
}

export async function bookmarkToHold(
  list: BookmarkedList,
  token: string | undefined
): Promise<string | undefined> {
  const { query } = list;
  if (query === undefined || isResultQuery(query)) return undefined;
  if (query.bookmark === undefined || token === undefined) return undefined;
  if (readBookmarkToken(token) === null) return undefined;
  const code = await contentsCodeOf(list, query);
  return code === null ? undefined : `${code}${BETWEEN}${tokenAlone(token)}`;
}

export async function bookmarkInUse(
  { db, env, params, query }: BookmarkedList,
  held: string | null
): Promise<string | undefined> {
  if (held === null || query === undefined || isResultQuery(query))
    return undefined;
  const open = await query.bookmark?.open(
    { db: localQueryDb(db), env },
    params
  );
  return open === undefined
    ? undefined
    : tokenNaming(held.slice(held.indexOf(BETWEEN) + 1), open);
}

export async function bookmarkToSend(
  list: BookmarkedList,
  held: string
): Promise<string | undefined> {
  const token = await bookmarkInUse(list, held);
  if ((await bookmarkToHold(list, token)) !== held) return undefined;
  return (await hasUnprovenRows(list.db)) ? undefined : token;
}
