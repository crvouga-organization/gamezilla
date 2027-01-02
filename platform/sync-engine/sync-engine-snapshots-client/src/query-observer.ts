import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import { isEqual } from '@platform/equal-shared/is-equal';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import { validateSync } from '@platform/sync-engine-results-shared/operation-outcome';
import { canonicalJson } from '@platform/sync-engine-shared/canonical';
import type {
  ObservableQuery,
  QueryParams,
  QueryValue,
} from '@platform/sync-engine-shared/queries-types';
import type { ResultPeriod } from '@platform/sync-engine-shared/result-query';
import {
  InvalidQueryParams,
  parseParamsSync,
} from '@platform/sync-engine-shared/standard-schema';
import type { QueryDescription } from './describe-query';
import { describeQuery, scopeOfDescription } from './describe-query';
import type { SnapshotRow } from './query-snapshots';
import {
  parseStoredResultValue,
  SNAPSHOT_COLUMNS,
  touchSnapshotRead,
} from './query-snapshots';
import type {
  QueryState,
  QueryWatch,
  QueryWatchOptions,
  StateInputs,
  StoredSnapshot,
} from './query-state';
import { deriveQueryState } from './query-state';
import type { ScopeActivityStore } from './scope-activity';

export type ScopeSubscriptionSpec = QueryWatchOptions & {
  readonly name: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly version?: number;
  readonly period?: string;
};

export type ScopeSubscription = { readonly unsubscribe: () => void };

type ObservedWatch<T> = {
  readonly getSnapshot: () => T;
  readonly getHydrated: () => boolean;
  readonly subscribe: (listener: () => void) => () => void;
};

export type ObservedStatus = {
  readonly getSnapshot: () => { readonly online: boolean };
  readonly subscribe: (listener: () => void) => () => void;
};

export type ObserverDeps = {
  readonly subscribeScope: (spec: ScopeSubscriptionSpec) => ScopeSubscription;
  readonly refreshStale: (scope: string) => void;
  readonly activity: ScopeActivityStore;
  readonly watch: <T extends Record<string, unknown>>(
    query: Sql<T>
  ) => ObservedWatch<readonly T[]>;
  readonly status: ObservedStatus;
  readonly now: () => number;
  readonly actorId: () => string;
  readonly timers: Timers;
  readonly touchRead: (scope: string) => Promise<void>;
  readonly onError: (error: unknown) => void;
};

type AnyDef = ObservableQuery;
type ObservedParams = Readonly<Record<string, unknown>>;
type ObservedSpec<D> = {
  readonly definition: D;
  readonly description: QueryDescription;
  readonly params: ObservedParams;
  readonly release: () => void;
};
type Attached = {
  readonly scope: string;
  readonly period: ResultPeriod | null;
  readonly subscription: ScopeSubscription;
  readonly snapshot: ObservedWatch<readonly SnapshotRow[]>;
  readonly rows: ObservedWatch<readonly Record<string, unknown>[]> | null;
  readonly disposers: readonly (() => void)[];
};

function isRecord(value: unknown): value is ObservedParams {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

type Answer<D extends AnyDef> = {
  readonly definition: D;
  readonly value: QueryValue<D>;
};

function answerIn(definition: AnyDef, held: unknown): Answer<AnyDef> | null {
  if (definition.storage === 'result') {
    const read = validateSync(definition.result, held);
    return read.ok ? { definition, value: read.value } : null;
  }
  return Array.isArray(held) && held.every(isRecord)
    ? { definition, value: held }
    : null;
}

function isAnswerFor<D extends AnyDef>(
  answer: Answer<AnyDef> | null,
  def: D
): answer is Answer<D> {
  return answer?.definition === def;
}

function isObservedFor<D extends AnyDef>(
  entry: unknown,
  def: D
): entry is ObservedQuery<D> {
  return entry instanceof ObservedQuery && entry.definition === def;
}

function watchOf<D extends AnyDef>(
  observed: ObservedQuery<D>
): QueryWatch<QueryValue<D>> {
  return {
    getSnapshot: observed.getSnapshot,
    subscribe: observed.subscribe,
  };
}

const PENDING_WRITES = sql<{ c: number | string }>`
  SELECT COUNT(*) AS c FROM sync_engine_mutations
  WHERE deleted_at IS NULL AND waits_until IS NULL
`;

function snapshotQuery(scope: string): Sql<SnapshotRow> {
  return sql<SnapshotRow>`
    SELECT ${SNAPSHOT_COLUMNS} FROM sync_engine_query_snapshots
    WHERE scope_hash = ${scope} AND deleted_at IS NULL
    LIMIT 1
  `;
}

function storedSnapshot(row: SnapshotRow | undefined): StoredSnapshot | null {
  if (row === undefined) return null;
  const time = (value: string | null): number | null => {
    if (value === null) return null;
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  };
  return {
    state: row.state,
    validatedAtMs: time(row.validated_at),
    sourceAsOfMs: time(row.source_as_of),
  };
}

class ObservedQuery<D extends AnyDef> {
  private attached: Attached | null = null;
  private readonly listeners = new Set<() => void>();
  private pendingWrites: ObservedWatch<
    readonly { c: number | string }[]
  > | null = null;
  private timer: unknown = null;
  private current: QueryState<QueryValue<D>> = { availability: 'reading' };
  private parsed: {
    readonly raw: string;
    readonly value: QueryValue<D>;
  } | null = null;
  private refs = 0;
  private stopStatus: (() => void) | null = null;
  private readonly timerActions = {
    deadline: (): void => this.onDeadline(),
    recheck: (): void => this.onRecheck(),
  };

  readonly definition: D;
  private readonly description: QueryDescription;
  private readonly params: ObservedParams;
  private readonly release: () => void;

  constructor(
    private readonly deps: ObserverDeps,
    spec: ObservedSpec<D>
  ) {
    assert.defined(deps, 'ObservedQuery requires observer dependencies');
    assert.nonEmptyString(
      spec.description.name,
      'ObservedQuery requires a named query description'
    );
    this.definition = spec.definition;
    this.description = spec.description;
    this.params = spec.params;
    this.release = spec.release;
  }

  getSnapshot = (): QueryState<QueryValue<D>> => this.current;

  subscribe = (
    listener: () => void,
    options?: QueryWatchOptions
  ): (() => void) => {
    this.listeners.add(listener);
    this.refs += 1;
    if (this.refs === 1) this.start(options);
    return () => {
      this.listeners.delete(listener);
      this.refs -= 1;
      if (this.refs === 0) this.stop();
    };
  };

  private start(options?: QueryWatchOptions): void {
    assert.positiveInteger(
      this.refs,
      'ObservedQuery.start requires at least one subscriber'
    );
    assert.ok(
      this.attached === null,
      'ObservedQuery.start must not attach an already attached query'
    );
    this.attach(options);
    this.pendingWrites = this.deps.watch(PENDING_WRITES);
    const stopPending = this.pendingWrites.subscribe(() => this.recompute());
    const stopStatus = this.deps.status.subscribe(() => this.recompute());
    this.stopStatus = () => {
      stopPending();
      stopStatus();
    };
    this.recompute();
    this.schedule();
  }

  private stop(): void {
    assert.equals(
      this.refs,
      0,
      'ObservedQuery.stop requires zero active subscribers'
    );
    this.detach();
    this.stopStatus?.();
    this.stopStatus = null;
    this.pendingWrites = null;
    if (this.timer !== null) this.deps.timers.clearTimeout(this.timer);
    this.timer = null;
    this.release();
  }

  private attach(options?: QueryWatchOptions): void {
    assert.ok(
      this.attached === null,
      'ObservedQuery.attach requires detached state'
    );
    const description = this.description;
    const period = description.periodAt(this.deps.now());
    const scope = scopeOfDescription({
      description,
      params: this.params,
      period,
      actorId: this.deps.actorId(),
    });
    const subscription = this.deps.subscribeScope({
      name: description.name,
      params: this.params,
      ...(options?.asksAgain ? { asksAgain: true } : {}),
      ...(description.version === null
        ? {}
        : {
            version: description.version,
            ...(period === null ? {} : { period: period.key }),
          }),
    });
    const snapshot = this.deps.watch(snapshotQuery(scope));
    const rows =
      description.read === null
        ? null
        : this.deps.watch(description.read(this.params));
    const disposers = [
      snapshot.subscribe(() => this.recompute()),
      this.deps.activity.subscribe(scope, () => this.recompute()),
      ...(rows === null ? [] : [rows.subscribe(() => this.recompute())]),
    ];
    this.attached = { scope, period, subscription, snapshot, rows, disposers };
    void this.deps.touchRead(scope).catch(this.deps.onError);
  }

  private detach(): void {
    const attached = this.attached;
    if (attached === null) return;
    assert.defined(
      attached.subscription,
      'ObservedQuery.detach requires an active scope subscription'
    );
    for (const dispose of attached.disposers) dispose();
    attached.subscription.unsubscribe();
    this.attached = null;
    this.parsed = null;
  }

  private valueOf(
    row: SnapshotRow | undefined,
    attached: Attached
  ): StateInputs<QueryValue<D>>['value'] {
    assert.defined(
      attached,
      'ObservedQuery.valueOf requires an attached query'
    );
    if (row === undefined) return { ok: false };
    if (attached.rows !== null) {
      if (row.state !== 'present') return { ok: false };
      const rows = answerIn(this.definition, attached.rows.getSnapshot());
      return isAnswerFor(rows, this.definition)
        ? { ok: true, value: rows.value }
        : { ok: false };
    }
    if (this.parsed !== null && this.parsed.raw === row.value)
      return { ok: true, value: this.parsed.value };
    const held = parseStoredResultValue(row);
    if (!held.ok || row.value === null) return { ok: false };
    const answer = answerIn(this.definition, held.value);
    if (!isAnswerFor(answer, this.definition)) return { ok: false };
    this.parsed = { raw: row.value, value: answer.value };
    return { ok: true, value: answer.value };
  }

  private recompute(): void {
    const attached = this.attached;
    if (attached === null) return;
    assert.nonNegative(
      this.description.staleAfterMs,
      'ObservedQuery staleAfterMs must be non-negative'
    );
    const row = attached.snapshot.getSnapshot()[0];
    const hydrated =
      attached.snapshot.getHydrated() &&
      (attached.rows?.getHydrated() ?? true) &&
      (this.pendingWrites?.getHydrated() ?? false);
    const next = deriveQueryState<QueryValue<D>>({
      hydrated,
      snapshot: storedSnapshot(row),
      value: this.valueOf(row, attached),
      activity: this.deps.activity.get(attached.scope),
      online: this.deps.status.getSnapshot().online,
      nowMs: this.deps.now(),
      staleAfterMs: this.description.staleAfterMs,
      pendingWrites: Number(this.pendingWrites?.getSnapshot()[0]?.c ?? 0),
    });
    if (isEqual(next, this.current)) return;
    this.current = next;
    for (const listener of [...this.listeners]) listener();
  }

  private outOfDateAtMs(nowMs: number): number {
    const state = this.current;
    if (state.availability !== 'available') return nowMs;
    const { status, validatedAtMs } = state.freshness;
    if (status === 'stale' || validatedAtMs > nowMs) return nowMs;
    return validatedAtMs + this.description.staleAfterMs + 1;
  }

  private schedule(): void {
    assert.nonNegative(
      this.description.staleAfterMs,
      'ObservedQuery staleAfterMs must be non-negative for scheduling'
    );
    if (this.timer !== null) this.deps.timers.clearTimeout(this.timer);
    this.timer = null;
    const attached = this.attached;
    if (attached === null) return;
    const nowMs = this.deps.now();
    const outOfDateAtMs = this.outOfDateAtMs(nowMs);
    const deadline = Math.min(
      attached.period?.endsAtMs ?? Infinity,
      outOfDateAtMs > nowMs
        ? outOfDateAtMs
        : nowMs + this.description.staleAfterMs
    );
    this.timer = this.deps.timers.setTimeout(
      this.timerActions.deadline,
      Math.max(1, deadline - nowMs)
    );
  }

  private belongsToAnotherPeriod(attached: Attached, nowMs: number): boolean {
    return this.description.periodAt(nowMs)?.key !== attached.period?.key;
  }

  private onDeadline(): void {
    assert.nonNegativeInteger(
      this.refs,
      'ObservedQuery subscriber count must be non-negative on deadline'
    );
    this.timer = null;
    const attached = this.attached;
    if (attached === null) return;
    const nowMs = this.deps.now();
    if (this.belongsToAnotherPeriod(attached, nowMs)) {
      this.detach();
      this.attach();
      this.recompute();
    } else {
      this.recompute();
      if (this.attached !== attached) return;
      if (this.outOfDateAtMs(nowMs) <= nowMs) {
        this.timer = this.deps.timers.setTimeout(this.timerActions.recheck, 0);
        return;
      }
    }
    this.schedule();
  }

  private onRecheck(): void {
    assert.nonNegativeInteger(
      this.refs,
      'ObservedQuery subscriber count must be non-negative on recheck'
    );
    this.timer = null;
    const attached = this.attached;
    if (attached === null) return;
    const nowMs = this.deps.now();
    if (this.belongsToAnotherPeriod(attached, nowMs)) {
      this.detach();
      this.attach();
      this.recompute();
    } else {
      this.recompute();
      if (this.attached !== attached) return;
      if (this.outOfDateAtMs(nowMs) <= nowMs)
        this.deps.refreshStale(attached.scope);
    }
    this.schedule();
  }
}

export type QueryObservers = {
  readonly open: <D extends AnyDef>(
    def: D,
    params: QueryParams<D>
  ) => QueryWatch<QueryValue<D>>;
};

function createQueryObservers(deps: ObserverDeps): QueryObservers {
  const open = new Map<string, unknown>();
  return {
    open<D extends AnyDef>(
      def: D,
      params: QueryParams<D>
    ): QueryWatch<QueryValue<D>> {
      const parsed = parseParamsSync(def, params);
      if (!isRecord(parsed))
        throw new InvalidQueryParams(def.name, 'expected an object of params');
      const description = describeQuery(def);
      const key = `${description.name}\0${String(description.version)}\0${canonicalJson(parsed)}`;
      const cached = open.get(key);
      if (isObservedFor(cached, def)) return watchOf(cached);
      const created = new ObservedQuery<D>(deps, {
        definition: def,
        description,
        params: parsed,
        release: () => {
          if (open.get(key) === created) open.delete(key);
        },
      });
      open.set(key, created);
      return watchOf(created);
    },
  };
}

const TOUCH_READ_THROTTLE_MS = 60_000;
const MAX_TOUCH_HISTORY = 256;

export function createEngineObservers(args: {
  readonly db: Pick<SqlClient, 'run'>;
  readonly runtime: {
    readonly subscribe: (spec: ScopeSubscriptionSpec) => ScopeSubscription;
    readonly refreshStale: (scope: string) => void;
    readonly activity: ScopeActivityStore;
  };
  readonly watch: ObserverDeps['watch'];
  readonly status: ObservedStatus;
  readonly now: () => number;
  readonly timers: Timers;
  readonly actorId: () => string;
  readonly onError: (error: unknown) => void;
}): QueryObservers {
  const lastTouched = new Map<string, number>();
  return createQueryObservers({
    subscribeScope: (spec) => args.runtime.subscribe(spec),
    refreshStale: (scope) => args.runtime.refreshStale(scope),
    activity: args.runtime.activity,
    watch: args.watch,
    status: args.status,
    now: args.now,
    actorId: args.actorId,
    timers: args.timers,
    touchRead: (scope) => {
      const nowMs = args.now();
      const previous = lastTouched.get(scope);
      if (previous !== undefined && nowMs - previous < TOUCH_READ_THROTTLE_MS) {
        return Promise.resolve();
      }
      lastTouched.delete(scope);
      if (lastTouched.size >= MAX_TOUCH_HISTORY) {
        const oldest = lastTouched.keys().next().value;
        if (oldest !== undefined) lastTouched.delete(oldest);
      }
      lastTouched.set(scope, nowMs);
      return touchSnapshotRead(args.db, scope, new Date(nowMs).toISOString());
    },
    onError: args.onError,
  });
}
