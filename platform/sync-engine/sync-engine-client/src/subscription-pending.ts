import type { Timers } from '@platform/clock-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import {
  resultScopeQualifier,
  scopeHash,
} from '@platform/sync-engine-shared/canonical';
import type { QueryRetryNotice } from '@platform/sync-engine-shared/define-query';
import type { QueryRegistry } from '@platform/sync-engine-shared/queries-types';
import type { QueryRequestItem } from '@platform/sync-engine-shared/v2';
import type { RetentionLimits } from '@platform/sync-engine-snapshots-client/result-retention';
import type * as queryRetry from '@platform/sync-engine-wire-client/query-network-retry';
import type { PostQueries } from '@platform/sync-engine-wire-client/query-wire-response';
import type { MergeApplierDeps } from './merge';

export type QueryRequest = QueryRequestItem;

export type QuerySubscriptionSpec = {
  readonly name: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly version?: number;
  readonly period?: string;
  readonly settleOnNetworkError?: boolean;
  readonly onQueryNotice?: (notice: QueryRetryNotice | null) => void;
};

export type QuerySubscription = {
  readonly unsubscribe: () => void;
  readonly waitForFirstSync: () => Promise<void>;
};

export type ActiveSubscription = {
  readonly scope: string;
  readonly name: string;
  readonly params: Readonly<Record<string, unknown>>;
};

export type SubscriptionRuntimeOptions = {
  readonly db: SqlClient;
  readonly postQueries: PostQueries;
  readonly getMergeDeps: () => MergeApplierDeps;
  readonly queryRegistry?: QueryRegistry | undefined;
  readonly onError: (error: unknown) => void;
  readonly onSynced: () => void;
  readonly onSweepStarted?: (scopes: readonly string[]) => void;
  readonly onScopeSettled?: (scope: string) => void;
  readonly lifecycle?: AppLifecycle | undefined;
  readonly untilReachable?: queryRetry.UntilReachable | undefined;
  readonly timers: Timers;
  readonly now?: (() => number) | undefined;
  readonly coalesceMs?: number;
  readonly reconcileIntervalMs?: number | undefined;
  readonly retention?: RetentionLimits | undefined;
  readonly actorId: () => string;
};

export function scopeOfSpec(
  spec: QuerySubscriptionSpec,
  actorId: string
): string {
  return scopeHash(
    spec.name,
    spec.params,
    spec.version === undefined
      ? undefined
      : resultScopeQualifier({
          version: spec.version,
          period: spec.period ?? null,
          actorId,
        })
  );
}

export type PendingSweep = 'all' | Set<string>;

export type FlushWaiter = {
  readonly after: number;
  readonly resolve: () => void;
};

export function mergePending(
  current: PendingSweep | null,
  next: 'all' | Iterable<string>
): PendingSweep {
  if (next === 'all' || current === 'all') return 'all';
  const set = current ?? new Set<string>();
  for (const scope of next) set.add(scope);
  return set;
}

export function resolveWaiters(waiters: Array<() => void>): void {
  if (waiters.length === 0) return;
  const pending = waiters.splice(0);
  for (const resolve of pending) resolve();
}

export function resolveFlushWaiters(
  waiters: FlushWaiter[],
  sweepsDone: number
): void {
  for (let i = waiters.length - 1; i >= 0; i -= 1) {
    const waiter = waiters[i];
    if (waiter === undefined || waiter.after > sweepsDone) continue;
    waiters.splice(i, 1);
    waiter.resolve();
  }
}

export type CleanCandidate = {
  readonly scope: string;
  readonly version: number;
};

export type VersionedScopeContext = {
  readonly cleanScopes: Set<string>;
  readonly dataVersion?: () => number;
  readonly scopeVersion?: (scope: string) => number;
};

export function currentScopeVersion(
  ctx: VersionedScopeContext,
  scope: string
): number {
  return ctx.scopeVersion?.(scope) ?? ctx.dataVersion?.() ?? 0;
}

export function commitCleanScopes(
  ctx: VersionedScopeContext,
  candidates: readonly CleanCandidate[]
): void {
  for (const candidate of candidates) {
    if (candidate.version === currentScopeVersion(ctx, candidate.scope)) {
      ctx.cleanScopes.add(candidate.scope);
    }
  }
}

export type PendingEntry = {
  readonly spec: {
    readonly name: string;
    readonly params: Readonly<Record<string, unknown>>;
    readonly version?: number;
    readonly period?: string;
    readonly settleOnNetworkError?: boolean;
  };
  readonly scope: string;
  firstSync: Promise<void>;
  resolveFirst: () => void;
  firstDone: boolean;
  refs: number;
  generation: number;
  outdatedFirstAnswers: number;
  stopped: boolean;
};

export function createSweepEntry(
  spec: PendingEntry['spec'],
  scope: string
): PendingEntry {
  let resolveFirst = (): void => undefined;
  const firstSync = new Promise<void>((resolve) => {
    resolveFirst = resolve;
  });
  return {
    spec,
    scope,
    firstSync,
    resolveFirst,
    firstDone: false,
    refs: 0,
    generation: 0,
    outdatedFirstAnswers: 0,
    stopped: false,
  };
}

export function unansweredFirst<E extends PendingEntry>(
  pending: PendingSweep,
  active: readonly E[]
): { readonly now: readonly E[]; readonly later: readonly string[] } {
  const unanswered = active.filter((entry) => !entry.firstDone);
  if (pending === 'all' || unanswered.length === 0)
    return { now: active, later: [] };
  return {
    now: unanswered,
    later: active
      .filter((entry) => entry.firstDone)
      .map((entry) => entry.scope),
  };
}

export function resetSweepEntry(entry: PendingEntry): void {
  entry.stopped = false;
  if (!entry.firstDone) return;
  entry.firstDone = false;
  entry.firstSync = new Promise<void>((resolve) => {
    entry.resolveFirst = resolve;
  });
}

export function sumTableVersions(
  tables: readonly string[],
  versions: ReadonlyMap<string, number>
): number {
  let sum = 0;
  for (const table of tables) sum += versions.get(table) ?? 0;
  return sum;
}

type AckFenceDeps = {
  readonly entries: ReadonlyMap<string, PendingEntry>;
  readonly inFlightScopes: () => readonly string[];
  readonly scopeTables: (scope: string) => readonly string[] | null;
  readonly enqueue: (scopes: readonly string[]) => void;
};

export function createAckFence(deps: AckFenceDeps) {
  const readBeforeAck = new Set<string>();
  const holdsAny = (
    scope: string,
    written: ReadonlySet<string> | null
  ): boolean => {
    if (written === null) return true;
    const tables = deps.scopeTables(scope);
    return tables === null || tables.some((table) => written.has(table));
  };
  return {
    sweepStarted: (): void => readBeforeAck.clear(),
    acknowledged(written: ReadonlySet<string> | null): void {
      const inFlight = deps.inFlightScopes();
      const needRefetch = inFlight.filter((scope) => holdsAny(scope, written));
      for (const entry of deps.entries.values()) {
        if (inFlight.includes(entry.scope) && !holdsAny(entry.scope, written)) {
          readBeforeAck.add(entry.scope);
          continue;
        }
        entry.generation += 1;
        if (!entry.firstDone && !entry.stopped && entry.refs > 0)
          needRefetch.push(entry.scope);
      }
      if (needRefetch.length > 0) deps.enqueue(needRefetch);
    },
    rereadIfReadBeforeAck(scope: string): boolean {
      if (!readBeforeAck.has(scope)) return false;
      deps.enqueue([scope]);
      return true;
    },
  };
}
