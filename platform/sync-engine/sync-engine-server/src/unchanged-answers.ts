import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import {
  bookmarkSamples,
  readBookmarkToken,
} from '@platform/sync-engine-shared/bookmark';
import {
  canonicalJson,
  sha256Hex,
} from '@platform/sync-engine-shared/canonical';
import { resolveQueryStubParams } from '@platform/sync-engine-shared/define-query';
import {
  ownerChangeIdsRead,
  topicRowId,
} from '@platform/sync-engine-shared/owner-changes';
import type {
  QueryDef,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import { changesBehindId, changesBehindIn } from './bookmarked-query';
import { enforceResultSql } from './enforce-query-sql';
import type { QueryBatchItem } from './parse-batch-body';
import type { SyncAppAuth } from './sync-app-auth';
import { type ChangeNumbers, readChangeNumbers } from './topic-positions';

export const STAMP_MAX_AGE_MS = 3 * 24 * 60 * 60_000;

type OwnerQuery = {
  readonly def: QueryDef<unknown>;
  readonly code: string;
  readonly tables: readonly string[];
};

type StampedItem = OwnerQuery & {
  readonly index: number;
  readonly item: QueryBatchItem;
  readonly changeIds: readonly string[];
};

export type StampCheck = {
  readonly auth: SyncAppAuth;
  readonly nowMs: number;
  readonly items: readonly StampedItem[];
  readonly numbers: ChangeNumbers;
  readonly changesBehindBookmarks: string | undefined;
};

type StampCheckArgs = {
  readonly db: Pick<SqlClient, 'query'>;
  readonly registry: QueryRegistry;
  readonly auth: SyncAppAuth;
  readonly nowMs: number;
  readonly items: readonly QueryBatchItem[];
};

const ownerQueries = new WeakMap<QueryDef<unknown>, Promise<OwnerQuery>>();

async function describeOwnerQuery(def: QueryDef<unknown>): Promise<OwnerQuery> {
  const statements: string[] = [];
  const tables = new Set<string>();
  const db = {
    query: async (statement: Sql<unknown>) => {
      statements.push(statement.sql);
      for (const table of enforceResultSql(statement, def.name, []).sources)
        tables.add(table);
      return [];
    },
  };
  const env = {
    actorId: 'actor',
    deviceId: 'device',
    accountId: null,
    isAnon: false,
    now: () => new Date(0),
  };
  const params = await resolveQueryStubParams(def);
  for (const held of bookmarkSamples(def))
    await def.run({ db, env, ...held }, params);
  for (const table of def.hydrates) tables.add(table);
  assert.ok(tables.size > 0, `Query ${def.name}: reads no table to watch`);
  return {
    def,
    code: sha256Hex(canonicalJson([statements, def.limit])),
    tables: [...tables].sort(),
  };
}

export function ownerQueryOf(def: QueryDef<unknown>): Promise<OwnerQuery> {
  let known = ownerQueries.get(def);
  if (known === undefined) {
    known = describeOwnerQuery(def);
    ownerQueries.set(def, known);
  }
  return known;
}

function ownerDefOf(
  registry: QueryRegistry,
  item: QueryBatchItem
): QueryDef<unknown> | undefined {
  const def = registry[item.name];
  return item.stamp !== undefined &&
    def !== undefined &&
    !isResultQuery(def) &&
    def.changesWith === 'owner'
    ? def
    : undefined;
}

function holdsBookmark(
  registry: QueryRegistry,
  { bookmark, name }: QueryBatchItem
): boolean {
  const def = registry[name];
  return (
    readBookmarkToken(bookmark) !== null &&
    def !== undefined &&
    !isResultQuery(def) &&
    def.bookmark !== undefined
  );
}

export function hasStamps(
  registry: QueryRegistry,
  items: readonly QueryBatchItem[]
): boolean {
  return items.some((item) => ownerDefOf(registry, item) !== undefined);
}

export async function startStampCheck(
  args: StampCheckArgs
): Promise<StampCheck | null> {
  const { auth, nowMs, registry } = args;
  if (auth.actorId.length === 0) return null;
  const items = await Promise.all(
    args.items.flatMap((item, index) => {
      const def = ownerDefOf(registry, item);
      if (def === undefined) return [];
      return [
        ownerQueryOf(def).then((query) => ({
          ...query,
          index,
          item,
          changeIds: [
            ...ownerChangeIdsRead(auth.actorId, query.tables),
            ...(def.changesAlsoWith ?? []).map(topicRowId),
          ],
        })),
      ];
    })
  );
  const countsBehind = args.items.some((item) => holdsBookmark(registry, item));
  const ids = new Set(items.flatMap(({ changeIds }) => changeIds));
  if (ids.size === 0) return null;
  if (countsBehind) ids.add(changesBehindId(auth.actorId));
  try {
    const numbers = await readChangeNumbers(args.db, [...ids].sort());
    return {
      auth,
      nowMs,
      items,
      numbers,
      changesBehindBookmarks: countsBehind
        ? changesBehindIn(numbers, auth.actorId)
        : undefined,
    };
  } catch {
    return null;
  }
}

function stampOf(
  check: StampCheck,
  { code, changeIds, item }: StampedItem,
  hash: string,
  issuedAtMs: number
): string {
  const { actorId, deviceId, accountId, isAnon } = check.auth;
  const proof = sha256Hex(
    canonicalJson([
      hash,
      issuedAtMs,
      code,
      item.params,
      [actorId, deviceId, accountId, isAnon],
      changeIds.map((id) => check.numbers.get(id) ?? '0'),
      ...(item.bookmark === undefined ? [] : [item.bookmark]),
    ])
  );
  return `${issuedAtMs}.${proof}`;
}

function isUnchanged(check: StampCheck, stamped: StampedItem): boolean {
  const { lastHash, stamp } = stamped.item;
  if (lastHash === undefined || stamp === undefined) return false;
  const issuedAtMs = Number(stamp.slice(0, stamp.indexOf('.')));
  const ageMs = check.nowMs - issuedAtMs;
  return (
    ageMs >= 0 &&
    ageMs < STAMP_MAX_AGE_MS &&
    stampOf(check, stamped, lastHash, issuedAtMs) === stamp
  );
}

function withStamp(
  check: StampCheck,
  stamped: StampedItem,
  response: QueryResponse
): QueryResponse {
  const issue = (hash: string) => stampOf(check, stamped, hash, check.nowMs);
  if (response.status === 'ok')
    return { ...response, stamp: issue(response.hash) };
  const { lastHash } = stamped.item;
  return response.status === 'not_modified' && lastHash !== undefined
    ? { ...response, stamp: issue(lastHash) }
    : response;
}

export async function answerWithStamps(args: {
  readonly check: StampCheck;
  readonly items: readonly QueryBatchItem[];
  readonly mayRead: (
    def: QueryDef<unknown>,
    item: QueryBatchItem
  ) => Promise<boolean>;
  readonly run: (
    items: readonly QueryBatchItem[]
  ) => Promise<readonly QueryResponse[]>;
}): Promise<QueryResponse[]> {
  const { check, items, mayRead, run } = args;
  const unchanged = new Map<number, StampedItem>();
  for (const stamped of check.items)
    if (isUnchanged(check, stamped)) unchanged.set(stamped.index, stamped);
  const changed = items.flatMap((item, index) =>
    unchanged.has(index) ? [] : [{ item, index }]
  );
  const answers = new Map<number, QueryResponse>();
  const [ran] = await Promise.all([
    changed.length === 0 ? [] : run(changed.map(({ item }) => item)),
    ...[...unchanged].map(async ([index, { def, item }]) => {
      const allowed = await mayRead(def, item);
      answers.set(index, { status: allowed ? 'not_modified' : 'denied' });
    }),
  ]);
  const stampedAt = new Map(check.items.map((each) => [each.index, each]));
  for (const [position, { index }] of changed.entries()) {
    const response = ran[position];
    assert.defined(response, 'a changed query was left unanswered');
    const stamped = stampedAt.get(index);
    answers.set(
      index,
      stamped === undefined ? response : withStamp(check, stamped, response)
    );
  }
  return items.map((_, index) => {
    const answer = answers.get(index);
    assert.defined(answer, 'a query was left unanswered');
    return answer;
  });
}
