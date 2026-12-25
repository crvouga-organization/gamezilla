import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import {
  attachRequestReadScope,
  createRequestReadScope,
  getRequestReadScope,
  propagateRequestMeta,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import type {
  ComposedRunner,
  ExternalReads,
  ResultQueryRunner,
  SnapshotRunner,
} from '@pkgs/sync-engine-results-shared-ts/result-runner';
import {
  canonicalJson,
  hashResultSnapshot,
} from '@pkgs/sync-engine-shared-ts/canonical';
import { RetryableQueryError } from '@pkgs/sync-engine-shared-ts/define-query';
import type { QueryCtx } from '@pkgs/sync-engine-shared-ts/queries-types';
import { isComputedResult } from '@pkgs/sync-engine-shared-ts/result-query';
import { parseStandardSchema } from '@pkgs/sync-engine-shared-ts/standard-schema';
import type {
  QueryResponse,
  ResultSnapshotWire,
} from '@pkgs/sync-engine-shared-ts/v2';
import { enforceResultSql, toRowQuery } from './enforce-query-sql';
import { inSnapshot, type SnapshotDb } from './in-snapshot';

class ResultQueryContractViolation extends Error {
  constructor(
    readonly queryName: string,
    detail: string
  ) {
    assert.nonEmptyString(
      queryName,
      'ResultQueryContractViolation: queryName must be non-empty'
    );
    assert.nonEmptyString(
      detail,
      'ResultQueryContractViolation: detail must be non-empty'
    );
    super(`ResultQueryContractViolation: query "${queryName}" ${detail}`);
    this.name = 'ResultQueryContractViolation';
  }
}

const PERIOD_RETRY_MS = 1000;

const DEFAULT_COMPOSE_TIMEOUT_MS = 8_000;

export type ComposedQueryEnv = {
  readonly external: ExternalReads;
  readonly timers: Timers;
  readonly timeoutMs?: number;
};

export type ResultQueryDeps = {
  readonly composed?: ComposedQueryEnv;
  readonly db: SnapshotDb;
  readonly auth: {
    readonly actorId: string;
    readonly deviceId: string;
    readonly accountId: string | null;
    readonly isAnon: boolean;
    readonly now: () => Date;
    readonly authenticatedAtMs?: number;
  };
  readonly nextCheckpoint: () => string;
};

export type ResultQueryInput = {
  readonly params: unknown;
  readonly lastHash?: string | undefined;
  readonly version?: number | undefined;
  readonly period?: string | undefined;
};

function runtimeEnv(deps: ResultQueryDeps): QueryCtx['env'] {
  return {
    actorId: deps.auth.actorId,
    deviceId: deps.auth.deviceId,
    accountId: deps.auth.accountId,
    isAnon: deps.auth.isAnon,
    now: deps.auth.now,
    ...(deps.auth.authenticatedAtMs === undefined
      ? {}
      : { authenticatedAtMs: deps.auth.authenticatedAtMs }),
  };
}

function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

async function authorized(
  deps: ResultQueryDeps,
  runner: ResultQueryRunner<unknown, unknown>,
  params: unknown
): Promise<boolean> {
  if (runner.authorize === undefined)
    return runner.allowAnon === true || deps.auth.actorId.length > 0;
  const ctx: QueryCtx = {
    db: propagateRequestMeta(deps.db, {
      query: (query: Sql<unknown>) => deps.db.query(toRowQuery(query)),
    }),
    env: runtimeEnv(deps),
  };
  try {
    return await runner.authorize(ctx, params);
  } catch {
    return false;
  }
}

function snapshotCtx(
  deps: ResultQueryDeps,
  def: ResultQueryRunner<unknown, unknown>['contract'],
  sources: Set<string>,
  query: SnapshotDb['query']
): QueryCtx {
  return {
    db: propagateRequestMeta(deps.db, {
      query: async (statement: Sql<unknown>) => {
        const enforced = enforceResultSql(statement, def.name, def.sources);
        for (const table of enforced.sources) sources.add(table);
        return query(enforced.query);
      },
    }),
    env: runtimeEnv(deps),
  };
}

async function readSnapshot(
  deps: ResultQueryDeps,
  runner: SnapshotRunner<unknown, unknown>,
  params: unknown
) {
  const def = runner.contract;
  const sources = new Set<string>(def.sources);
  let statementCount = 0;
  const runRead = (tx: Pick<SnapshotDb, 'query'>) =>
    runner.run(
      snapshotCtx(deps, def, sources, (statement) => {
        statementCount += 1;
        if (runner.singleStatement === true && statementCount > 1) {
          throw new ResultQueryContractViolation(
            def.name,
            'declared singleStatement but executed more than one statement'
          );
        }
        return tx.query(statement);
      }),
      params
    );
  const output =
    runner.singleStatement === true
      ? await runRead(deps.db)
      : await inSnapshot(deps.db, runRead);
  return { output, sources: [...sources].sort(), externalAsOfMs: null };
}

function withDeadline<T>(
  composed: ComposedQueryEnv,
  queryName: string,
  work: Promise<T>
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = composed.timers.setTimeout(
      () =>
        reject(
          new RetryableQueryError(
            'source_slow',
            1_000,
            `Query ${queryName} did not finish within its deadline`
          )
        ),
      composed.timeoutMs ?? DEFAULT_COMPOSE_TIMEOUT_MS
    );
    work.then(
      (value) => {
        composed.timers.clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        composed.timers.clearTimeout(timer);
        reject(error);
      }
    );
  });
}

async function readComposed(
  deps: ResultQueryDeps,
  runner: ComposedRunner<unknown, unknown>,
  params: unknown
) {
  const def = runner.contract;
  const composed = deps.composed;
  assert.defined(
    composed,
    `Result query ${def.name}: a composed runner needs external reads`
  );
  const sources = new Set<string>(def.sources);
  const asOfs: number[] = [];
  const external: ExternalReads = {
    invalidate: (key) => composed.external.invalidate(key),
    read: async (options, load) => {
      const read = await composed.external.read(options, load);
      asOfs.push(read.asOfMs);
      return read;
    },
  };
  const output = await withDeadline(
    composed,
    def.name,
    runner.compose(
      {
        ...snapshotCtx(deps, def, sources, (statement) =>
          deps.db.query(statement)
        ),
        external,
      },
      params
    )
  );
  return {
    output,
    sources: [...sources].sort(),
    externalAsOfMs: asOfs.length === 0 ? null : Math.min(...asOfs),
  };
}

async function boundedValue(
  runner: ResultQueryRunner<unknown, unknown>,
  value: unknown
): Promise<unknown> {
  const def = runner.contract;
  const parsed = await parseStandardSchema(def.result, value);
  if (!parsed.ok)
    throw new ResultQueryContractViolation(
      def.name,
      `returned a value its result schema rejects: ${parsed.issues.map((issue) => issue.message).join('; ')}`
    );
  const canonical = canonicalJson(parsed.value);
  const bytes = utf8Bytes(canonical);
  if (bytes > def.maxBytes)
    throw new ResultQueryContractViolation(
      def.name,
      `returned ${String(bytes)} bytes, over its ${String(def.maxBytes)} byte bound`
    );
  return JSON.parse(canonical) as unknown;
}

function sourceAsOfIso(
  computedAsOfMs: number | null,
  externalAsOfMs: number | null
): string | null {
  const known = [computedAsOfMs, externalAsOfMs].filter(
    (value): value is number => value !== null
  );
  return known.length === 0 ? null : new Date(Math.min(...known)).toISOString();
}

function periodKeyFor(
  deps: ResultQueryDeps,
  def: ResultQueryRunner<unknown, unknown>['contract'],
  input: ResultQueryInput
): string | null {
  const period = def.period?.(deps.auth.now().getTime()) ?? null;
  if (
    period !== null &&
    input.period !== undefined &&
    input.period !== period.key
  )
    throw new RetryableQueryError(
      'period_mismatch',
      PERIOD_RETRY_MS,
      `Query ${def.name}: client period ${input.period} is not ${period.key}`
    );
  return period?.key ?? null;
}

async function readOutput(
  deps: ResultQueryDeps,
  runner: ResultQueryRunner<unknown, unknown>,
  params: unknown
) {
  return runner.compose === undefined
    ? readSnapshot(deps, runner, params)
    : readComposed(deps, runner, params);
}

type ReadOutput = {
  readonly output: unknown;
  readonly sources: readonly string[];
  readonly externalAsOfMs: number | null;
};

async function wireSnapshot(
  runner: ResultQueryRunner<unknown, unknown>,
  read: ReadOutput,
  periodKey: string | null
): Promise<ResultSnapshotWire> {
  const def = runner.contract;
  const { output, sources, externalAsOfMs } = read;
  const computed = isComputedResult(output);
  const value = await boundedValue(runner, computed ? output.value : output);
  assert.ok(
    sources.length > 0,
    `Result query ${def.name} read no source tables`
  );
  return {
    value,
    sources: [...sources],
    sourceAsOf: sourceAsOfIso(
      computed ? output.sourceAsOfMs : null,
      externalAsOfMs
    ),
    period: periodKey,
  };
}

function ensureRequestScope(deps: ResultQueryDeps): ResultQueryDeps {
  if (getRequestReadScope(deps.db) !== undefined) return deps;
  const runTransaction = deps.db.transaction;
  const db: SnapshotDb =
    runTransaction === undefined
      ? { query: (statement) => deps.db.query(statement) }
      : {
          query: (statement) => deps.db.query(statement),
          transaction: runTransaction.bind(deps.db),
        };
  return {
    ...deps,
    db: attachRequestReadScope(
      propagateRequestMeta(deps.db, db),
      createRequestReadScope()
    ),
  };
}

type SpeculativeRead =
  | { readonly ok: true; readonly read: ReadOutput }
  | { readonly ok: false; readonly error: unknown };

function startSpeculativeSnapshot(
  deps: ResultQueryDeps,
  runner: SnapshotRunner<unknown, unknown>,
  params: unknown
): Promise<SpeculativeRead> {
  try {
    return readSnapshot(deps, runner, params).then(
      (read): SpeculativeRead => ({ ok: true, read }),
      (error: unknown): SpeculativeRead => ({ ok: false, error })
    );
  } catch (error) {
    return Promise.resolve({ ok: false, error });
  }
}

async function authorizeAndReadResult(
  scopedDeps: ResultQueryDeps,
  runner: ResultQueryRunner<unknown, unknown>,
  params: unknown
): Promise<{ readonly checkpoint: string; readonly read: ReadOutput } | null> {
  if (
    runner.compose === undefined &&
    runner.singleStatement === true &&
    runner.authorize !== undefined
  ) {
    const authPromise = authorized(scopedDeps, runner, params);
    const speculative = startSpeculativeSnapshot(scopedDeps, runner, params);
    if (!(await authPromise)) {
      await speculative;
      return null;
    }
    const checkpoint = scopedDeps.nextCheckpoint();
    const outcome = await speculative;
    if (!outcome.ok) throw outcome.error;
    return { checkpoint, read: outcome.read };
  }
  if (!(await authorized(scopedDeps, runner, params))) return null;
  const checkpoint = scopedDeps.nextCheckpoint();
  return { checkpoint, read: await readOutput(scopedDeps, runner, params) };
}

export async function runResultQuery(
  deps: ResultQueryDeps,
  runner: ResultQueryRunner<unknown, unknown>,
  input: ResultQueryInput
): Promise<QueryResponse> {
  const scopedDeps = ensureRequestScope(deps);
  const def = runner.contract;
  const parsedParams = await parseStandardSchema(def.params, input.params);
  if (!parsedParams.ok) return { status: 'denied' };
  if (input.version !== undefined && input.version !== def.version)
    return { status: 'unsupported', supportedVersion: def.version };
  const periodKey = periodKeyFor(scopedDeps, def, input);
  const authorizedRead = await authorizeAndReadResult(
    scopedDeps,
    runner,
    parsedParams.value
  );
  if (authorizedRead === null) return { status: 'denied' };
  const result = await wireSnapshot(runner, authorizedRead.read, periodKey);
  const hash = hashResultSnapshot(result);
  if (input.lastHash !== undefined && input.lastHash === hash)
    return { status: 'not_modified' };
  return { status: 'ok', checkpoint: authorizedRead.checkpoint, hash, result };
}
