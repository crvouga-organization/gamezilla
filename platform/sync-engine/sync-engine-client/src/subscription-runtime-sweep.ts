import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';
import type { QueryRetryNotice } from '@platform/sync-engine-shared/define-query';
import type {
  QueryContract,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import type { QueryRequestItem } from '@platform/sync-engine-shared/v2';
import type { NamedList } from '@platform/sync-engine-snapshots-client/list-positions';
import { confirmSnapshots } from '@platform/sync-engine-snapshots-client/query-snapshots';
import type { RetentionLimits } from '@platform/sync-engine-snapshots-client/result-retention';
import type { ScopeActivityStore } from '@platform/sync-engine-snapshots-client/scope-activity';
import { postQueryBatch } from '@platform/sync-engine-wire-client/post-query-batch';
import type {
  PostQueries,
  SyncQueryResponse,
} from '@platform/sync-engine-wire-client/query-wire-response';
import type { MergeApplierDeps } from './merge';
import { denyScope } from './merge';
import { applyMergeBatch } from './merge-batch';
import { isOptimisticPeerCacheKnownEmpty } from './optimistic-peer-rows';
import { type Held, readHeld, readHeldOf } from './scope-progress';
import {
  baseQueryItem,
  buildSweepRequests,
  ensureMissingEntitySnapshots,
  isScopeDrifted,
} from './subscription-cache-keys';
import {
  type CleanCandidate,
  commitCleanScopes,
  currentScopeVersion,
  type PendingEntry,
} from './subscription-pending';
import {
  type AnswerBatch,
  answerOf,
  askedFor,
  createAnswerBatch,
  isHttpNetworkError,
  markFirstOnNetworkError,
  markSweepFirst,
  type Settlement,
} from './sweep-answers';

export type SweepEntry = PendingEntry;

export type AskedPositions = {
  readonly asking: (lists: readonly NamedList[]) => void;
  readonly confirmed: (scope: string) => void;
  readonly denied: (scope: string) => void;
};

export type SubscriptionSweepContext = {
  readonly db: SqlClient;
  readonly postQueries: PostQueries;
  readonly getMergeDeps: () => MergeApplierDeps;
  readonly queryRegistry?: QueryRegistry;
  readonly onError: (error: unknown) => void;
  readonly onSynced: () => void;
  readonly onQueryNotice?: (
    scope: string,
    notice: QueryRetryNotice | null
  ) => void;
  readonly onScopeSettled?: (scope: string) => void;
  readonly onAnswered?: (scope: string, response: SyncQueryResponse) => void;
  readonly rereadIfReadBeforeAck?: (scope: string) => boolean;
  readonly askAgain?: (scope: string) => void;
  readonly ensureBusWatch: () => void;
  readonly cleanScopes: Set<string>;
  readonly dataVersion?: () => number;
  readonly scopeVersion?: (scope: string) => number;
  readonly isRunning: () => boolean;
  readonly activity: ScopeActivityStore;
  readonly recordSources: (scope: string, sources: readonly string[]) => void;
  readonly pinnedScopes: () => ReadonlySet<string>;
  readonly retention: RetentionLimits;
  readonly positions?: AskedPositions | undefined;
};

export function contractOf(
  ctx: Pick<SubscriptionSweepContext, 'queryRegistry'>,
  entry: SweepEntry
): QueryContract | undefined {
  return ctx.queryRegistry?.[entry.spec.name];
}

async function settleDenied(
  ctx: SubscriptionSweepContext,
  entry: SweepEntry,
  settlement: Settlement
): Promise<void> {
  const contract = contractOf(ctx, entry);
  const kind =
    contract !== undefined && isResultQuery(contract) ? 'result' : 'entities';
  await denyScope(ctx.getMergeDeps(), {
    scopeHash: entry.scope,
    queryName: entry.spec.name,
    kind,
  });
  ctx.positions?.denied(entry.scope);
  ctx.activity.succeeded(entry.scope);
  if (settlement.isCurrent()) {
    markSweepFirst(entry);
    ctx.onScopeSettled?.(entry.scope);
  }
}

type DeferredNotModified = {
  readonly entry: SweepEntry;
  readonly settlement: Settlement;
  readonly contract: QueryContract | undefined;
  readonly stamp?: string | undefined;
};

function canKeepScopeClean(
  ctx: SubscriptionSweepContext,
  scope: string,
  startScopeVersions: ReadonlyMap<string, number> | undefined,
  startDataVersion: number | undefined
): boolean {
  const start = startScopeVersions?.get(scope) ?? startDataVersion;
  return (
    (start === undefined || currentScopeVersion(ctx, scope) === start) &&
    isOptimisticPeerCacheKnownEmpty(ctx.db)
  );
}

function isStayedClean(
  args: Parameters<typeof applySweepResponses>[0],
  entry: SweepEntry
): boolean {
  const clean =
    ((args.cleanBeforeSweep?.has(entry.scope) ?? false) &&
      args.ctx.cleanScopes.has(entry.scope)) ||
    (args.verifiedCleanScopes?.has(entry.scope) ?? false);
  return (
    clean &&
    canKeepScopeClean(
      args.ctx,
      entry.scope,
      args.startScopeVersions,
      args.startDataVersion
    )
  );
}

export async function confirmUnchanged(
  ctx: SubscriptionSweepContext,
  confirmed: readonly DeferredNotModified[],
  onSettled: (scope: string) => void = () => undefined
): Promise<void> {
  const active = confirmed.filter((item) => item.settlement.isCurrent());
  if (active.length === 0) return;
  const deps = ctx.getMergeDeps();
  const now = deps.env.now();
  await stampScopesConfirmed(
    ctx.db,
    active.map((item) => item.entry.scope),
    now
  );
  await saveStamps(
    ctx.db,
    active.flatMap(({ entry, stamp }) =>
      stamp === undefined ? [] : [{ scope: entry.scope, stamp }]
    )
  );
  await ensureMissingEntitySnapshots(ctx.db, active, now.toISOString());
  if (active.some((item) => item.contract !== undefined))
    deps.bus.emit(['sync_engine_query_snapshots']);
  for (const { entry, settlement } of active) {
    if (!settlement.isCurrent()) continue;
    ctx.activity.succeeded(entry.scope);
    markSweepFirst(entry);
    ctx.onSynced();
    ctx.onScopeSettled?.(entry.scope);
    onSettled(entry.scope);
  }
}

async function flushConfirmedNotModified(
  ctx: SubscriptionSweepContext,
  deferred: readonly DeferredNotModified[],
  newlyClean: CleanCandidate[],
  startVersions: {
    readonly startScopeVersions?: ReadonlyMap<string, number> | undefined;
    readonly startDataVersion?: number | undefined;
  }
): Promise<void> {
  const { startScopeVersions, startDataVersion } = startVersions;
  await confirmUnchanged(ctx, deferred, (scope) => {
    ctx.positions?.confirmed(scope);
    if (canKeepScopeClean(ctx, scope, startScopeVersions, startDataVersion))
      recordClean(ctx, newlyClean, scope);
  });
}

async function settleRefusal(
  ctx: SubscriptionSweepContext,
  entry: SweepEntry,
  response: Exclude<SyncQueryResponse, { status: 'not_modified' | 'ok' }>,
  settlement: Settlement
): Promise<void> {
  if (response.status === 'retry_later') {
    ctx.onQueryNotice?.(entry.scope, {
      code: response.code,
      retryAfterMs: response.retryAfterMs,
    });
    return;
  }
  ctx.onQueryNotice?.(entry.scope, null);
  if (response.status === 'denied') {
    if (ctx.rereadIfReadBeforeAck?.(entry.scope) === true) return;
    await settleDenied(ctx, entry, settlement);
    return;
  }
  ctx.activity.fail(entry.scope, 'incompatible');
  markSweepFirst(entry);
}

type HealOutcome = 'none' | 'clean' | 'dirty';

async function healNotModifiedIfDrifted(
  ctx: SubscriptionSweepContext,
  entry: SweepEntry,
  settlement: Settlement,
  stayedClean: boolean
): Promise<HealOutcome> {
  if (stayedClean || !settlement.isCurrent()) return 'none';
  const drifted = await isScopeDrifted({
    db: ctx.db,
    entry,
    contract: contractOf(ctx, entry),
    getMergeDeps: ctx.getMergeDeps,
  });
  if (!drifted || !settlement.isCurrent()) return 'none';
  return refetchInFull(ctx, entry, settlement);
}

async function refetchInFull(
  ctx: SubscriptionSweepContext,
  entry: SweepEntry,
  settlement: Settlement
): Promise<HealOutcome> {
  const heldWhenAsked = await readHeldOf(ctx.db, entry.scope, entry.spec.name);
  const asked = { ...settlement, heldWhenAsked, bookmarkSent: undefined };
  ctx.positions?.asking([{ scope: entry.scope, name: entry.spec.name }]);
  const [full] = await postQueryBatch(ctx.postQueries, [
    baseQueryItem(entry.spec),
  ]);
  if (full === undefined || full.status !== 'ok' || !settlement.isCurrent())
    return 'none';
  const answer = await answerOf(ctx, entry, full, asked);
  let clean = false;
  if (answer !== null)
    await applyMergeBatch(ctx.getMergeDeps(), [
      {
        work: answer.work,
        settle: (outcome) => {
          clean = answer.settle(outcome);
        },
      },
    ]);
  return clean ? 'clean' : 'dirty';
}

function recordClean(
  ctx: SubscriptionSweepContext,
  newlyClean: CleanCandidate[],
  scope: string
): void {
  newlyClean.push({ scope, version: currentScopeVersion(ctx, scope) });
}

async function applyEntryResponse(input: {
  readonly args: Parameters<typeof applySweepResponses>[0];
  readonly entry: SweepEntry;
  readonly bookmarkSent: string | undefined;
  readonly response: SyncQueryResponse;
  readonly deferred: DeferredNotModified[];
  readonly newlyClean: CleanCandidate[];
  readonly answers: AnswerBatch;
}): Promise<void> {
  const { args, entry, response, deferred, newlyClean, answers } = input;
  const capturedGen = args.gens.get(entry.scope);
  if (capturedGen !== entry.generation) return;
  if (!args.ctx.isRunning() || entry.stopped) return;
  const settlement: Settlement = {
    ...askedFor(entry, args.held?.get(entry.scope)),
    bookmarkSent: input.bookmarkSent,
    isCurrent: () =>
      capturedGen === entry.generation &&
      args.ctx.isRunning() &&
      !entry.stopped,
  };
  args.ctx.onAnswered?.(entry.scope, response);
  if (response.status === 'ok') {
    args.ctx.onQueryNotice?.(entry.scope, null);
    const answer = await answerOf(args.ctx, entry, response, settlement);
    if (answer === null) return;
    await answers.add({
      work: answer.work,
      settle: (outcome) => {
        if (answer.settle(outcome))
          recordClean(args.ctx, newlyClean, entry.scope);
      },
    });
    return;
  }
  await answers.save();
  if (response.status === 'not_modified') {
    await collectNotModified({
      args,
      entry,
      settlement,
      stamp: response.stamp,
      deferred,
      newlyClean,
    });
    return;
  }
  await settleRefusal(args.ctx, entry, response, settlement);
}

export async function applySweepResponses(args: {
  readonly ctx: SubscriptionSweepContext;
  readonly active: readonly SweepEntry[];
  readonly gens: Map<string, number>;
  readonly responses: readonly SyncQueryResponse[];
  readonly cleanBeforeSweep?: ReadonlySet<string>;
  readonly verifiedCleanScopes?: ReadonlySet<string>;
  readonly startScopeVersions?: ReadonlyMap<string, number>;
  readonly startDataVersion?: number;
  readonly held?: ReadonlyMap<string, Held>;
  readonly requests?: readonly QueryRequestItem[];
}): Promise<void> {
  if (args.responses.length !== args.active.length) {
    throw new Error(
      `query batch length mismatch: ${args.responses.length} responses for ${args.active.length} requests`
    );
  }
  const newlyClean: CleanCandidate[] = [];
  const deferred: DeferredNotModified[] = [];
  const answers = createAnswerBatch(args.ctx);
  try {
    for (const [i, entry] of args.active.entries()) {
      const response = args.responses[i];
      if (response !== undefined)
        await applyEntryResponse({
          args,
          entry,
          bookmarkSent: args.requests?.[i]?.bookmark,
          response,
          deferred,
          newlyClean,
          answers,
        });
    }
  } finally {
    await answers.save();
  }
  await flushConfirmedNotModified(args.ctx, deferred, newlyClean, {
    startScopeVersions: args.startScopeVersions,
    startDataVersion: args.startDataVersion,
  });
  commitCleanScopes(args.ctx, newlyClean);
  await answers.finish();
}

async function collectNotModified(input: {
  readonly args: Parameters<typeof applySweepResponses>[0];
  readonly entry: SweepEntry;
  readonly settlement: Settlement;
  readonly stamp: string | undefined;
  readonly deferred: DeferredNotModified[];
  readonly newlyClean: CleanCandidate[];
}): Promise<void> {
  const { args, entry, settlement, stamp, deferred, newlyClean } = input;
  args.ctx.onQueryNotice?.(entry.scope, null);
  const healed = await healNotModifiedIfDrifted(
    args.ctx,
    entry,
    settlement,
    isStayedClean(args, entry)
  );
  if (healed !== 'none') {
    if (healed === 'clean') recordClean(args.ctx, newlyClean, entry.scope);
    return;
  }
  if (settlement.isCurrent()) {
    deferred.push({
      entry,
      settlement,
      stamp,
      contract: contractOf(args.ctx, entry),
    });
  }
}

function listsOf(active: readonly SweepEntry[]) {
  return active.map(({ scope, spec: { name } }) => ({ scope, name }));
}

export async function runSubscriptionSweep(
  ctx: SubscriptionSweepContext,
  active: readonly SweepEntry[]
): Promise<void> {
  ctx.positions?.asking(listsOf(active));
  const unanswered = active.filter((entry) => !entry.firstDone);
  const known = active
    .filter((entry) => entry.firstDone)
    .map((entry) => ({ entry, generation: entry.generation }));
  await sweepTogether(ctx, unanswered);
  const wanted = known.filter((it) => it.generation === it.entry.generation);
  await sweepTogether(
    ctx,
    wanted.map(({ entry }) => entry)
  );
}

async function sweepTogether(
  ctx: SubscriptionSweepContext,
  active: readonly SweepEntry[]
): Promise<void> {
  if (active.length === 0) return;
  for (const entry of active) entry.generation += 1;
  const gens = new Map(active.map((e) => [e.scope, e.generation]));
  const lists = listsOf(active);
  ctx.positions?.asking(lists);
  try {
    const startDataVersion = ctx.dataVersion?.() ?? 0;
    const startScopeVersions = new Map(
      active.map((entry) => [
        entry.scope,
        currentScopeVersion(ctx, entry.scope),
      ])
    );
    const cleanBeforeSweep = new Set(
      active
        .filter((entry) => ctx.cleanScopes.has(entry.scope))
        .map((entry) => entry.scope)
    );
    const verifiedCleanScopes = new Set<string>();
    const [held, requests] = await Promise.all([
      readHeld(
        ctx.db,
        active.map(({ scope, spec }) => ({ scope, queryName: spec.name }))
      ),
      buildSweepRequests(ctx, active, verifiedCleanScopes),
    ]);
    if (!ctx.isRunning()) return;
    ctx.positions?.asking(lists);
    const responses = await postQueryBatch(ctx.postQueries, requests);
    if (!ctx.isRunning()) return;
    await applySweepResponses({
      ctx,
      active,
      gens,
      responses,
      cleanBeforeSweep,
      verifiedCleanScopes,
      startScopeVersions,
      startDataVersion,
      held,
      requests,
    });
  } catch (error) {
    if (isHttpNetworkError(error)) {
      markFirstOnNetworkError(active, gens, ctx);
    }
    throw error;
  }
}

async function stampScopesConfirmed(
  db: SqlTx,
  scopeHashes: readonly string[],
  now: Date
): Promise<void> {
  if (scopeHashes.length === 0) return;
  const nowIso = now.toISOString();
  await runSqlChunks(scopeHashes, 900, async (chunk) => {
    await db.run(sql`
      UPDATE sync_engine_scope_meta
      SET last_active_at = ${nowIso}
      WHERE scope_hash IN (${join(chunk)})
        AND deleted_at IS NULL
    `);
  });
  await confirmSnapshots(db, scopeHashes, nowIso);
}

export async function saveStamps(
  db: SqlTx,
  stamps: readonly { readonly scope: string; readonly stamp: string }[]
): Promise<void> {
  await runSqlChunks(stamps, 300, async (chunk) => {
    const cases = chunk.map(
      (item) => sql`WHEN ${item.scope} THEN ${item.stamp}`
    );
    await db.run(sql`
      UPDATE sync_engine_scope_meta
      SET last_stamp = CASE scope_hash ${join(cases, ' ')} END
      WHERE scope_hash IN (${join(chunk.map((item) => item.scope))})
        AND deleted_at IS NULL
    `);
  });
}

export async function readLastSyncedAtMs(
  db: Pick<SqlClient, 'query'>
): Promise<number | null> {
  const rows = await db.query(sql<{ readonly at: string | null }>`
    SELECT MAX(last_active_at) AS "at"
    FROM sync_engine_scope_meta
    WHERE deleted_at IS NULL
  `);
  const at = rows[0]?.at ?? null;
  if (at === null) return null;
  const ms = Date.parse(at);
  return Number.isFinite(ms) ? ms : null;
}

export async function seedLastSyncedAt(args: {
  readonly db: Pick<SqlClient, 'query'>;
  readonly known: () => number | null;
  readonly apply: (lastSyncedAtMs: number) => void;
}): Promise<void> {
  const stored = await readLastSyncedAtMs(args.db).catch(() => null);
  if (stored === null) return;
  const known = args.known();
  if (known !== null && known >= stored) return;
  args.apply(stored);
}
