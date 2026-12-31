import { assert } from '@platform/assert-shared/singleton';
import type {
  QueryContract,
  QueryCtx,
  QueryDef,
  QueryDefInput,
  QueryTables,
  ReadableQueryDef,
} from './queries-types';
import { DEFAULT_QUERY_LIMIT } from './queries-types';
import type { ResultQueryDef, ResultQueryInput } from './result-query';
import {
  DEFAULT_RESULT_BYTES,
  DEFAULT_RESULT_STALE_AFTER_MS,
  resultLimitsAreValid,
} from './result-query';
import { emptyObjectSchema, parseStandardSchema } from './standard-schema';

type SharedQueryInput<P> = Omit<
  QueryDef<P>,
  | 'limitIsDefault'
  | 'storage'
  | 'authority'
  | 'run'
  | 'runMany'
  | 'sharedCacheTopic'
> & {
  readonly sharedCacheTopic: NonNullable<QueryDef<P>['sharedCacheTopic']>;
  readonly run: (ctx: Pick<QueryCtx, 'db'>, params: P) => Promise<QueryTables>;
  readonly runMany?: (
    ctx: Pick<QueryCtx, 'db'>,
    params: readonly P[]
  ) => Promise<readonly QueryTables[]>;
};

type EntityQueryInput = QueryDefInput<unknown> | SharedQueryInput<unknown>;

export function defineQuery<
  const N extends string,
  P = Record<string, never>,
  R = unknown,
>(q: ResultQueryInput<N, P, R>): ResultQueryDef<N, P, R>;
export function defineQuery<
  P = Record<string, never>,
  Row extends Record<string, unknown> = Record<string, unknown>,
>(
  q: QueryDefInput<P, Row> & {
    readonly read: NonNullable<QueryDef<P, Row>['read']>;
  }
): ReadableQueryDef<P, Row>;
export function defineQuery<P = Record<string, never>>(
  q: SharedQueryInput<P>
): QueryDef<P>;
export function defineQuery<P = Record<string, never>>(
  q: QueryDefInput<P>
): QueryDef<P>;
export function defineQuery(
  q: EntityQueryInput | ResultQueryInput<string, unknown, unknown>
): QueryContract {
  if ('result' in q) return defineResultQuery(q);
  return defineEntityQuery(q);
}

function resultQueryOptionalFields(
  q: ResultQueryInput<string, unknown, unknown>
) {
  return {
    ...(q.sampleParams === undefined ? {} : { sampleParams: q.sampleParams }),
    ...(q.period === undefined ? {} : { period: q.period }),
    ...(q.prewarm === undefined ? {} : { prewarm: q.prewarm }),
    ...(q.entryChannel === undefined ? {} : { entryChannel: q.entryChannel }),
  };
}

function defineResultQuery(
  q: ResultQueryInput<string, unknown, unknown>
): ResultQueryDef<string, unknown, unknown> {
  const def: ResultQueryDef<string, unknown, unknown> = {
    storage: 'result',
    authority: 'server',
    name: q.name,
    version: q.version ?? 1,
    params: q.params ?? emptyObjectSchema,
    result: q.result,
    retention: q.retention ?? 'opportunistic',
    staleAfterMs: q.staleAfterMs ?? DEFAULT_RESULT_STALE_AFTER_MS,
    maxBytes: q.maxBytes ?? DEFAULT_RESULT_BYTES,
    sources: [...(q.sources ?? [])].sort(),
    ...resultQueryOptionalFields(q),
  };
  const invalid = resultLimitsAreValid(def);
  assert.ok(invalid === null, invalid ?? '');
  return def;
}

function validateQueryScope(q: EntityQueryInput): void {
  const bad = (detail: string) => `Query ${q.name}: ${detail}`;
  assert.ok(
    q.bookmark === undefined ||
      (q.runMany === undefined &&
        q.sharedCacheTopic === undefined &&
        q.sharedCacheTopicFor === undefined),
    bad('a list with a bookmark is answered for one person alone')
  );
  assert.ok(
    q.changesAlsoWith === undefined || q.changesWith === 'owner',
    bad('only a list of the owner names what else changes it')
  );
  assert.ok(
    q.trustedForMs === undefined ||
      (q.changesWith !== undefined && q.trustedForMs > 0),
    bad('only a list whose changes are announced is trusted')
  );
}

function validateDeclaredHydrates(
  q: EntityQueryInput
): readonly string[] | undefined {
  const declared = q.hydrates;
  if (declared === undefined) return undefined;
  const sorted = [...declared].sort();
  assert.ok(
    sorted.length > 0 &&
      sorted.every((key, i) => key.length > 0 && key !== sorted[i - 1]),
    `Query ${q.name}: declare distinct non-empty table names`
  );
  return sorted;
}

function defineEntityQuery(q: EntityQueryInput): QueryDef<unknown> {
  const limitIsDefault = q.limit === undefined;
  const limit = q.limit ?? DEFAULT_QUERY_LIMIT;
  assert.ok(
    Number.isFinite(limit) && limit > 0,
    `Query ${q.name}: hard limit must be a positive number`
  );
  validateQueryScope(q);
  let resolvedHydrates = validateDeclaredHydrates(q);
  let wanted: string | undefined;
  const checkTableKeys = (tables: QueryTables): void => {
    const keys = Object.keys(tables).sort();
    if (resolvedHydrates === undefined) {
      assert.ok(keys.length > 0, `Query ${q.name}: run must return table keys`);
      resolvedHydrates = keys;
    }
    wanted ??= resolvedHydrates.join(',');
    const actual = keys.join(',');
    assert.ok(
      actual === wanted,
      `Query ${q.name}: run keys [${actual}] !== hydrates [${wanted}]`
    );
  };
  const runMany =
    q.sharedCacheTopic === undefined ? q.runMany : sharedBatchLoader(q.runMany);

  const def: QueryDef<unknown> = {
    ...q,
    ...(runMany === undefined
      ? {}
      : {
          async runMany(ctx: QueryCtx, params: readonly unknown[]) {
            const results = await runMany(ctx, params);
            assert.ok(
              results.length === params.length,
              `Query ${q.name}: runMany must answer every request`
            );
            results.forEach(checkTableKeys);
            return results;
          },
        }),
    storage: 'entities',
    authority: 'server',
    limit,
    limitIsDefault,
    params: q.params ?? emptyObjectSchema,
    get hydrates() {
      return resolvedHydrates ?? [];
    },
    async run(ctx, params) {
      const tables = await (q.sharedCacheTopic === undefined
        ? q.run(ctx, params)
        : q.run({ db: ctx.db }, params));
      checkTableKeys(tables);
      return tables;
    },
  };
  return def;
}

function sharedBatchLoader(
  load: SharedQueryInput<unknown>['runMany']
): QueryDef<unknown>['runMany'] {
  if (load === undefined) return undefined;
  return (ctx, params) => load({ db: ctx.db }, params);
}

export const STUB_QUERY_ENV: QueryCtx['env'] = {
  actorId: 'actor_resolve',
  deviceId: 'device_resolve',
  accountId: null,
  isAnon: false,
  now: () => new Date(0),
};

export async function resolveQueryStubParams(
  query: QueryContract
): Promise<unknown> {
  const paramsSchema = query.params ?? emptyObjectSchema;
  const empty = await parseStandardSchema(paramsSchema, {});
  if (empty.ok) return empty.value;
  if (query.sampleParams !== undefined) {
    const stubbed = await parseStandardSchema(paramsSchema, query.sampleParams);
    if (stubbed.ok) return stubbed.value;
  }
  throw new Error(
    `Query ${query.name}: params schema rejects {} — add sampleParams`
  );
}

export class RetryableQueryError extends Error {
  constructor(
    readonly code: string,
    readonly retryAfterMs: number,
    message: string
  ) {
    assert.nonEmptyString(code, 'code must be non-empty');
    assert.nonNegative(retryAfterMs, 'retryAfterMs must be nonnegative');
    super(message);
    this.name = 'RetryableQueryError';
  }
}

export type QueryRetryNotice = {
  readonly code: string;
  readonly retryAfterMs: number;
};
