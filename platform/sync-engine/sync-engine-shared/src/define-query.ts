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
  q: QueryDefInput<P>
): QueryDef<P>;
export function defineQuery(
  q: QueryDefInput<unknown> | ResultQueryInput<string, unknown, unknown>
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

function answersEveryRequest(
  q: QueryDefInput<unknown>,
  checkTableKeys: (tables: QueryTables) => void
): Pick<QueryDef<unknown>, 'runMany'> {
  const { runMany } = q;
  if (runMany === undefined) return {};
  return {
    async runMany(ctx: QueryCtx, params: readonly unknown[]) {
      const results = await runMany(ctx, params);
      assert.ok(
        results.length === params.length,
        `Query ${q.name}: runMany must answer every request`
      );
      results.forEach(checkTableKeys);
      return results;
    },
  };
}

function defineEntityQuery(q: QueryDefInput<unknown>): QueryDef<unknown> {
  const limitIsDefault = q.limit === undefined;
  const limit = q.limit ?? DEFAULT_QUERY_LIMIT;
  assert.ok(
    Number.isFinite(limit) && limit > 0,
    `Query ${q.name}: hard limit must be a positive number`
  );
  assert.ok(
    q.bookmark === undefined ||
      (q.runMany === undefined &&
        q.sharedCacheTopic === undefined &&
        q.sharedCacheTopicFor === undefined),
    `Query ${q.name}: a list with a bookmark is answered for one person alone`
  );
  assert.ok(
    q.changesAlsoWith === undefined || q.changesWith === 'owner',
    `Query ${q.name}: only a list of the owner names what else changes it`
  );
  assert.ok(
    q.trustedForMs === undefined ||
      (q.changesWith !== undefined && q.trustedForMs > 0),
    `Query ${q.name}: only a list whose changes are announced is trusted`
  );
  let resolvedHydrates: string[] | null = null;

  const baseParams = q.params ?? emptyObjectSchema;

  const checkTableKeys = (tables: QueryTables): void => {
    const keys = Object.keys(tables).sort();
    assert.ok(keys.length > 0, `Query ${q.name}: run must return table keys`);
    if (resolvedHydrates === null) {
      resolvedHydrates = keys;
    } else {
      const expected = [...resolvedHydrates].sort().join('\0');
      const got = keys.join('\0');
      assert.ok(
        expected === got,
        `Query ${q.name}: run keys [${keys.join(',')}] !== hydrates [${resolvedHydrates.join(',')}]`
      );
    }
  };

  const def: QueryDef<unknown> = {
    ...q,
    ...answersEveryRequest(q, checkTableKeys),
    storage: 'entities',
    authority: 'server',
    limit,
    limitIsDefault,
    params: baseParams,
    get hydrates() {
      return resolvedHydrates ?? [];
    },
    async run(ctx, params) {
      const tables = await q.run(ctx, params);
      checkTableKeys(tables);
      return tables;
    },
  };
  return def;
}

export const STUB_QUERY_ENV: QueryCtx['env'] = {
  actorId: 'actor_resolve',
  deviceId: 'device_resolve',
  accountId: null,
  isAnon: false,
  now: () => new Date(0),
};

const resolveStubCtx: QueryCtx = {
  db: {
    query: async () => [],
  },
  env: STUB_QUERY_ENV,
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
    `Query ${query.name}: params schema rejects {} and sampleParams is missing or invalid — add sampleParams`
  );
}

export async function resolveQueryHydrates(
  query: QueryDef<unknown>
): Promise<readonly string[]> {
  if (query.hydrates.length > 0) return query.hydrates;
  const resolved = await resolveQueryStubParams(query);
  await query.run(resolveStubCtx, resolved);
  return query.hydrates;
}

export class RetryableQueryError extends Error {
  constructor(
    readonly code: string,
    readonly retryAfterMs: number,
    message: string
  ) {
    assert.nonEmptyString(code, 'retryable query error code must be non-empty');
    assert.nonNegative(
      retryAfterMs,
      'retryable query error retryAfterMs must be nonnegative'
    );
    super(message);
    this.name = 'RetryableQueryError';
  }
}

export type QueryRetryNotice = {
  readonly code: string;
  readonly retryAfterMs: number;
};
