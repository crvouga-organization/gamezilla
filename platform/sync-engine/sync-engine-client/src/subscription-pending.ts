import type { Timers } from '@platform/clock-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { ReleasedAnswers } from '@platform/sync-engine-results-shared/released-answers';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import {
  resultScopeQualifier,
  scopeHash,
} from '@platform/sync-engine-shared/canonical';
import type { QueryRetryNotice } from '@platform/sync-engine-shared/define-query';
import type { QueryRegistry } from '@platform/sync-engine-shared/queries-types';
import type { QueryRequestItem } from '@platform/sync-engine-shared/v2';
import type { RetentionLimits } from '@platform/sync-engine-snapshots-client/result-retention';
import type { ServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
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
  readonly asksAgain?: boolean;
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
  readonly onPositionsChanged?: () => void;
  readonly lifecycle?: AppLifecycle | undefined;
  readonly untilReachable?: queryRetry.UntilReachable | undefined;
  readonly timers: Timers;
  readonly now?: (() => number) | undefined;
  readonly random?: (() => number) | undefined;
  readonly coalesceMs?: number;
  readonly reconcileIntervalMs?: number | undefined;
  readonly retention?: RetentionLimits | undefined;
  readonly actorId: () => string;
  readonly serverDemand?: ServerDemand | undefined;
  readonly expectsLink?: (() => boolean) | undefined;
  readonly releasedAnswers?: ReleasedAnswers | undefined;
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

export function mergePending(
  current: PendingSweep | null,
  next: 'all' | Iterable<string>
): PendingSweep {
  if (next === 'all' || current === 'all') return 'all';
  const set = current ?? new Set<string>();
  for (const scope of next) set.add(scope);
  return set;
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
  watchers: number;
  leftUnasked: boolean;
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
    watchers: 0,
    leftUnasked: false,
    stopped: false,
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

export type SavedChange = {
  readonly tables: ReadonlySet<string> | null;
  readonly untouched: ReadonlySet<string>;
};

type AckFenceDeps = {
  readonly entries: ReadonlyMap<string, PendingEntry>;
  readonly inFlightScopes: () => readonly string[];
  readonly scopeTables: (scope: string) => readonly string[] | null;
  readonly enqueue: (scopes: readonly string[]) => void;
  readonly check: (scopes: readonly string[]) => void;
};

export function createAckFence(deps: AckFenceDeps) {
  const readBeforeAck = new Set<string>();
  const holdsAny = (
    scope: string,
    { tables: written, untouched }: SavedChange
  ): boolean => {
    const name = deps.entries.get(scope)?.spec.name;
    if (name !== undefined && untouched.has(name)) return false;
    if (written === null) return true;
    const tables = deps.scopeTables(scope);
    return tables === null || tables.some((table) => written.has(table));
  };
  return {
    sweepStarted: (): void => readBeforeAck.clear(),
    acknowledged(change: SavedChange): void {
      const inFlight = deps.inFlightScopes();
      const needRefetch = inFlight.filter((scope) => holdsAny(scope, change));
      const unanswered: string[] = [];
      for (const entry of deps.entries.values()) {
        if (inFlight.includes(entry.scope) && !holdsAny(entry.scope, change)) {
          readBeforeAck.add(entry.scope);
          continue;
        }
        entry.generation += 1;
        if (!entry.firstDone && !entry.stopped && entry.refs > 0)
          unanswered.push(entry.scope);
      }
      if (needRefetch.length > 0) deps.enqueue(needRefetch);
      if (unanswered.length > 0) deps.check(unanswered);
    },
    rereadIfReadBeforeAck(scope: string): boolean {
      if (!readBeforeAck.has(scope)) return false;
      deps.enqueue([scope]);
      return true;
    },
  };
}
