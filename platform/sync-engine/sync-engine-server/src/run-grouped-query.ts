import { assert } from '@platform/assert-shared/singleton';
import type { Topic } from '@platform/pubsub-shared/topic';
import { propagateRequestMeta } from '@platform/sql-client-shared/statement-cache';
import type { Sql } from '@platform/sql-shared/sql';
import type {
  QueryCtx,
  QueryDef,
} from '@platform/sync-engine-shared/queries-types';
import { DEFAULT_QUERY_LIMIT } from '@platform/sync-engine-shared/queries-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import type {
  PreparedQuery,
  PreparedTablesResult,
  RunQueryDeps,
  RunQueryInput,
  SharedCacheResolution,
} from './run-query';

export type SpeculativeRun<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: unknown };

export function startSpeculativeRun<T>(
  work: () => Promise<T>
): Promise<SpeculativeRun<T>> {
  try {
    return work().then(
      (value): SpeculativeRun<T> => ({ ok: true, value }),
      (error: unknown): SpeculativeRun<T> => ({ ok: false, error })
    );
  } catch (error) {
    return Promise.resolve({ ok: false, error });
  }
}

export type GroupedQueryHelpers = {
  readonly authEnv: (auth: RunQueryDeps['auth']) => QueryCtx['env'];
  readonly snapshotEnforcedCtx: (
    deps: RunQueryDeps,
    env: QueryCtx['env'],
    limit: number,
    topic: Topic | undefined
  ) => { readonly ctx: QueryCtx; readonly snapshotSeq: () => string | null };
  readonly coldSnapshotTopic: (
    deps: Pick<RunQueryDeps, 'db' | 'sharedQueryCache' | 'batchTopicSeqs'>,
    def: QueryDef<unknown>,
    params: unknown
  ) => Topic | undefined;
  readonly isAuthorized: (
    deps: RunQueryDeps,
    def: QueryDef<unknown>,
    asked: Pick<QueryCtx, 'env' | 'bookmark'>,
    params: unknown
  ) => Promise<boolean>;
  readonly hasWarmSharedCacheEntry: (
    deps: Pick<RunQueryDeps, 'db' | 'sharedQueryCache'>,
    def: QueryDef<unknown>,
    params: unknown
  ) => boolean;
  readonly resolveSharedCache: (
    deps: RunQueryDeps,
    def: QueryDef<unknown>,
    params: unknown,
    awaitSeqBeforeRun: boolean
  ) => Promise<SharedCacheResolution | null>;
  readonly responseFromCached: (
    entry: NonNullable<SharedCacheResolution['hit']>,
    lastHash: string | undefined,
    checkpoint: string
  ) => QueryResponse;
  readonly runPreparedWithSnapshot: (
    deps: RunQueryDeps,
    def: QueryDef<unknown>,
    prepared: Pick<PreparedQuery, 'env' | 'limit' | 'params'>
  ) => Promise<PreparedTablesResult>;
};

type ParsedGroupItem =
  | { readonly ok: false }
  | { readonly ok: true; readonly params: unknown };

type Preparation =
  | { readonly response: QueryResponse }
  | { readonly prepared: PreparedQuery };

type StartedItem = {
  readonly input: RunQueryInput;
  readonly parsed: ParsedGroupItem;
  readonly auth?: Promise<boolean> | undefined;
  readonly shared?: Promise<SharedCacheResolution | null> | undefined;
};

function singleColdGroupTopic(
  helpers: GroupedQueryHelpers,
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  requests: readonly Pick<PreparedQuery, 'params'>[]
): Topic | undefined {
  let shared: Topic | undefined;
  for (const request of requests) {
    const topic = helpers.coldSnapshotTopic(deps, def, request.params);
    if (topic === undefined) return undefined;
    if (shared === undefined) shared = topic;
    else if (shared !== topic) return undefined;
  }
  return shared;
}

async function readTogetherUnlessClipped(
  helpers: GroupedQueryHelpers,
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  requests: readonly Pick<PreparedQuery, 'env' | 'limit' | 'params'>[]
): Promise<readonly PreparedTablesResult[] | null> {
  const [first] = requests;
  if (first === undefined) return [];
  assert.defined(def.runMany, `Query ${def.name}: runMany missing`);
  const limit = first.limit * requests.length;
  const { ctx, snapshotSeq } = helpers.snapshotEnforcedCtx(
    deps,
    first.env,
    limit,
    singleColdGroupTopic(helpers, deps, def, requests)
  );
  let clipped = false;
  const tables = await def.runMany(
    {
      env: ctx.env,
      db: propagateRequestMeta(deps.db, {
        query: async (query: Sql<unknown>) => {
          const rows = await ctx.db.query(query);
          if (rows.length > limit) clipped = true;
          return rows;
        },
      }),
    },
    requests.map((request) => request.params)
  );
  if (clipped) return null;
  const seq = snapshotSeq();
  return tables.map((entry) => ({ tables: entry, snapshotSeq: seq }));
}

function sameIndexList(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

async function finalizeItem(
  helpers: GroupedQueryHelpers,
  deps: RunQueryDeps,
  item: StartedItem,
  scope: {
    readonly queryName: string;
    readonly env: QueryCtx['env'];
    readonly limit: number;
  }
): Promise<Preparation> {
  if (!item.parsed.ok || item.auth === undefined || item.shared === undefined) {
    return { response: { status: 'denied' } };
  }
  const [authorized, shared] = await Promise.all([item.auth, item.shared]);
  if (!authorized) return { response: { status: 'denied' } };
  const checkpoint = deps.nextCheckpoint();
  if (shared !== null && shared.hit !== null) {
    if (shared.hit.truncated === true) {
      deps.onTruncated?.({ queryName: scope.queryName, limit: scope.limit });
    }
    return {
      response: helpers.responseFromCached(
        shared.hit,
        item.input.lastHash,
        checkpoint
      ),
    };
  }
  return {
    prepared: {
      params: item.parsed.params,
      env: scope.env,
      limit: scope.limit,
      shared: shared?.write ?? null,
      lastHash: item.input.lastHash,
      checkpoint,
    },
  };
}

function startGroupChecks(args: {
  readonly helpers: GroupedQueryHelpers;
  readonly deps: RunQueryDeps;
  readonly def: QueryDef<unknown>;
  readonly inputs: readonly RunQueryInput[];
  readonly parsedItems: readonly ParsedGroupItem[];
  readonly env: QueryCtx['env'];
  readonly limit: number;
}) {
  const { helpers, deps, def, inputs, parsedItems, env, limit } = args;
  const started: StartedItem[] = [];
  const coldIndices: number[] = [];
  const coldRequests: Pick<PreparedQuery, 'env' | 'limit' | 'params'>[] = [];
  for (const [index, input] of inputs.entries()) {
    const parsed = parsedItems[index] ?? { ok: false };
    if (!parsed.ok) {
      started.push({ input, parsed });
      continue;
    }
    const warm = helpers.hasWarmSharedCacheEntry(deps, def, parsed.params);
    started.push({
      input,
      parsed,
      auth: helpers.isAuthorized(deps, def, { env }, parsed.params),
      shared: helpers.resolveSharedCache(deps, def, parsed.params, warm),
    });
    if (!warm) {
      coldIndices.push(index);
      coldRequests.push({ params: parsed.params, env, limit });
    }
  }
  const speculative =
    def.authorize !== undefined && coldRequests.length > 0
      ? startSpeculativeRun(() =>
          readTogetherUnlessClipped(helpers, deps, def, coldRequests)
        )
      : undefined;
  return { started, coldIndices, speculative };
}

async function resolveGroupTables(args: {
  readonly helpers: GroupedQueryHelpers;
  readonly deps: RunQueryDeps;
  readonly def: QueryDef<unknown>;
  readonly coldIndices: readonly number[];
  readonly neededIndices: readonly number[];
  readonly requests: readonly PreparedQuery[];
  readonly speculative:
    | Promise<SpeculativeRun<readonly PreparedTablesResult[] | null>>
    | undefined;
}): Promise<readonly PreparedTablesResult[]> {
  const {
    helpers,
    deps,
    def,
    coldIndices,
    neededIndices,
    requests,
    speculative,
  } = args;
  let batched: readonly PreparedTablesResult[] | null = null;
  if (speculative !== undefined && sameIndexList(neededIndices, coldIndices)) {
    const outcome = await speculative;
    if (!outcome.ok) throw outcome.error;
    batched = outcome.value;
  } else {
    if (speculative !== undefined) await speculative;
    batched =
      requests.length === 0
        ? []
        : await readTogetherUnlessClipped(helpers, deps, def, requests);
  }
  return (
    batched ??
    (await Promise.all(
      requests.map((request) =>
        helpers.runPreparedWithSnapshot(deps, def, request)
      )
    ))
  );
}

export async function runGroupedQueryWith(
  helpers: GroupedQueryHelpers,
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  inputs: readonly RunQueryInput[]
): Promise<{
  readonly preparations: readonly Preparation[];
  readonly together: readonly PreparedTablesResult[];
}> {
  const paramsSchema = def.params;
  assert.defined(paramsSchema, `Query ${def.name}: params schema missing`);
  const parsedItems: ParsedGroupItem[] = await Promise.all(
    inputs.map(async (input): Promise<ParsedGroupItem> => {
      const parsed = await parseStandardSchema(paramsSchema, input.params);
      return parsed.ok ? { ok: true, params: parsed.value } : { ok: false };
    })
  );
  const limit = def.limit ?? DEFAULT_QUERY_LIMIT;
  const env = helpers.authEnv(deps.auth);
  const { started, coldIndices, speculative } = startGroupChecks({
    helpers,
    deps,
    def,
    inputs,
    parsedItems,
    env,
    limit,
  });
  const preparations = await Promise.all(
    started.map((item) =>
      finalizeItem(helpers, deps, item, { queryName: def.name, env, limit })
    )
  );
  const neededIndices: number[] = [];
  const requests: PreparedQuery[] = [];
  for (const [index, preparation] of preparations.entries()) {
    if ('prepared' in preparation) {
      neededIndices.push(index);
      requests.push(preparation.prepared);
    }
  }
  const together = await resolveGroupTables({
    helpers,
    deps,
    def,
    coldIndices,
    neededIndices,
    requests,
    speculative,
  });
  return { preparations, together };
}
