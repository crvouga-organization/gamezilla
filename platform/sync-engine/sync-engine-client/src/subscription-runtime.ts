import { assert } from '@platform/assert-shared/singleton';
import type {
  AppLifecycle,
  AppLifecycleEvent,
} from '@platform/sync-engine-shared/app-lifecycle';
import { alwaysOnLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import {
  isResultQuery,
  type QueryContract,
} from '@platform/sync-engine-shared/queries-types';
import {
  type ChangeListeners,
  createChangeListeners,
} from '@platform/sync-engine-snapshots-client/change-listeners';
import {
  type CoalescedRun,
  createCoalescedRun,
} from '@platform/sync-engine-snapshots-client/coalesced-run';
import { raceUntilAborted } from '@platform/sync-engine-snapshots-client/race-until-aborted';
import {
  createReconcileTick,
  FOREGROUND_RECONCILE_FRESH_MS,
  isForegroundSyncFresh,
  type ReconcileTick,
} from '@platform/sync-engine-snapshots-client/reconcile-tick';
import { DEFAULT_RETENTION_LIMITS } from '@platform/sync-engine-snapshots-client/result-retention';
import type { ScopeActivityStore } from '@platform/sync-engine-snapshots-client/scope-activity';
import { createScopeActivity } from '@platform/sync-engine-snapshots-client/scope-activity';
import {
  type ServerDemand,
  serverAlwaysNeeded,
} from '@platform/sync-engine-snapshots-client/server-demand';
import { createSweepWaiters } from '@platform/sync-engine-snapshots-client/sweep-waiters';
import * as queryRetry from '@platform/sync-engine-wire-client/query-network-retry';
import type { PostQueries } from '@platform/sync-engine-wire-client/query-wire-response';
import { isUnasked, leaveUnasked, settleAsCurrent } from './current-lists';
import { ListChecks } from './list-checks';
import { detachScope } from './merge';
import { createReleaseReader, type ReleaseReader } from './release-reader';
import {
  activeSubscriptions,
  leaveUnwatchedResults,
  leftoversOf,
  sweepEntries,
  sweepTargets,
  wantedAgain,
  watch,
  watchedLists,
} from './subscription-entries';
import {
  type ActiveSubscription,
  createAckFence,
  createSweepEntry,
  mergePending,
  type PendingSweep,
  type QueryRequest,
  type QuerySubscription,
  type QuerySubscriptionSpec,
  resetSweepEntry,
  type SavedChange,
  type SubscriptionRuntimeOptions,
  scopeOfSpec,
} from './subscription-pending';
import type {
  SweepEntry as Entry,
  SubscriptionSweepContext,
} from './subscription-runtime-sweep';
import { runSubscriptionSweep } from './subscription-runtime-sweep';
import { answerFromDevice, waitForFirstAnswers } from './sweep-answers';
import { createTableVersions, type TableVersions } from './table-versions';

export {
  type ActiveSubscription,
  FOREGROUND_RECONCILE_FRESH_MS,
  type QueryRequest,
  type QuerySubscription,
  type QuerySubscriptionSpec,
  type SubscriptionRuntimeOptions,
};

export const QUERY_RECONCILE_INTERVAL_MS = 30_000;

export const HARNESS_QUERY_RECONCILE_INTERVAL_MS = 500;

const STOPPED_QUERY = new Error('Subscription query lifecycle stopped');

export class SubscriptionRuntime {
  private readonly queryOutcomes: queryRetry.QueryRetryOutcomes;
  private readonly entries = new Map<string, Entry>();
  private readonly changes: ChangeListeners;
  private afterSweep: ((scopes: readonly string[]) => void) | null = null;
  private readonly reconcileTick: ReconcileTick;
  private readonly lifecycle: AppLifecycle;
  private readonly demand: ServerDemand;
  private readonly release: ReleaseReader;
  private readonly unasked: queryRetry.UnpromptedReads;
  readonly checks: ListChecks;
  private lastSyncedAtMs: number | null = null;
  private running = false;
  private foregrounded = true;
  private readonly disposers: (() => void)[] = [];
  private pending: PendingSweep | null = null;
  private inFlight = false;
  private requestAbort = new AbortController();
  private inFlightScopes: readonly string[] = [];
  private readonly waiters = createSweepWaiters({
    isPending: () => this.pending !== null,
    isSweeping: () => this.inFlight,
  });
  private readonly tables: TableVersions;
  private readonly leftovers = leftoversOf(this.entries, () => this.options);
  readonly activity: ScopeActivityStore = createScopeActivity();
  private readonly nextFlush: CoalescedRun;
  private readonly ackFence = createAckFence({
    entries: this.entries,
    inFlightScopes: () => this.inFlightScopes,
    scopeTables: (scope) => this.tables.scopeTables(scope),
    enqueue: (scopes) => this.enqueue(scopes),
    check: (scopes) => this.checks.check(scopes),
  });

  constructor(private readonly options: SubscriptionRuntimeOptions) {
    assert.defined(options.db, 'subscription runtime requires db');
    assert.defined(options.timers, 'subscription runtime requires timers');
    this.lifecycle = options.lifecycle ?? alwaysOnLifecycle();
    this.demand = options.serverDemand ?? serverAlwaysNeeded();
    this.changes = createChangeListeners(options.onError);
    this.tables = createTableVersions({
      db: options.db,
      bus: () => options.getMergeDeps().bus,
      queryOf: (scope) => this.queryOf(scope),
      onError: options.onError,
    });
    this.queryOutcomes = queryRetry.createQueryRetryOutcomes(
      options.timers,
      (scope) => this.enqueue([scope]),
      (scope, notice) =>
        this.activity.retry(scope, notice === null ? null : notice.retryAfterMs)
    );
    this.unasked = queryRetry.createUnpromptedReads(options, {
      signal: () => this.requestAbort.signal,
      ask: (scopes) => this.enqueue(scopes),
      check: () => this.checks.check('all'),
    });
    this.nextFlush = createCoalescedRun(
      options.timers,
      options.coalesceMs ?? 0,
      () => void this.flushPending().catch(this.options.onError)
    );
    const tickMs = options.reconcileIntervalMs ?? QUERY_RECONCILE_INTERVAL_MS;
    this.checks = new ListChecks({
      timers: options.timers,
      now: options.now ?? (() => options.getMergeDeps().env.now().getTime()),
      random: options.random ?? (() => 0),
      tickMs,
      registry: options.queryRegistry,
      lists: () => watchedLists(this.entries, options.queryRegistry),
      ask: (scopes) => this.enqueue(scopes),
      settle: (scopes) => void this.settleCurrent(scopes),
      leaveUnasked: (scopes) =>
        leaveUnasked(options, sweepEntries(this.entries, new Set(scopes))),
      onPositionsChanged: () => options.onPositionsChanged?.(),
      onTick: () => void this.askAboutLeftovers().catch(options.onError),
      expectsLink: options.expectsLink,
    });
    this.reconcileTick = createReconcileTick({
      timers: options.timers,
      intervalMs: tickMs,
      canAsk: () => this.canWake(),
      lists: () => watchedLists(this.entries, options.queryRegistry),
      checks: this.checks,
      ask: this.unasked.reconcile,
    });
    this.release = this.openRelease();
    this.foregrounded = this.lifecycle.isForeground();
  }

  private async askAboutLeftovers(): Promise<void> {
    this.wakeScopes(await this.tables.listsWithLeftovers(this.entries.keys()));
    await this.leftovers.forgetUnshown();
  }

  private openRelease(): ReleaseReader {
    return createReleaseReader({
      released: this.options.releasedAnswers,
      demand: this.demand,
      isOnline: () => this.lifecycle.isOnline(),
      context: (postQueries) => this.sweepContext(postQueries),
    });
  }

  private sweepContext(
    postQueries: PostQueries = this.options.postQueries
  ): SubscriptionSweepContext {
    const signal = this.requestAbort.signal;
    const needsServer = this.demand.isNeeded();
    return {
      db: this.options.db,
      postQueries: async (requests) => {
        if (signal.aborted) throw STOPPED_QUERY;
        const responses = await raceUntilAborted(postQueries(requests), signal);
        if (responses === null) throw STOPPED_QUERY;
        return responses;
      },
      getMergeDeps: this.options.getMergeDeps,
      ...(this.options.queryRegistry !== undefined
        ? { queryRegistry: this.options.queryRegistry }
        : {}),
      onError: this.options.onError,
      onSynced: needsServer ? this.options.onSynced : () => undefined,
      onQueryNotice: (scope, notice) => this.queryOutcomes.set(scope, notice),
      activity: this.activity,
      recordSources: this.tables.recordSources,
      pinnedScopes: () => new Set(this.entries.keys()),
      retention: this.options.retention ?? DEFAULT_RETENTION_LIMITS,
      onScopeSettled: (scope) => this.options.onScopeSettled?.(scope),
      onAnswered: this.reconcileTick.answered,
      positions: this.checks.asked,
      askAgain: (scope) => this.enqueue([scope]),
      rereadIfReadBeforeAck: this.ackFence.rereadIfReadBeforeAck,
      ensureBusWatch: this.tables.watch,
      cleanScopes: this.tables.cleanScopes,
      dataVersion: this.tables.dataVersion,
      scopeVersion: this.tables.scopeVersion,
      isRunning: () => this.running && !signal.aborted,
    };
  }

  start(): void {
    assert.defined(this.lifecycle, 'requires lifecycle');
    if (this.running) return;
    this.running = true;
    this.requestAbort = new AbortController();
    this.foregrounded = this.lifecycle.isForeground();
    this.disposers.push(
      this.lifecycle.subscribe((event) => this.onLifecycle(event)),
      this.demand.onNeeded(() => this.checks.check('all'))
    );
    this.tables.watch();
    this.reconcileTick.start();
    this.checks.check('all');
  }

  private queryOf(scope: string): QueryContract | undefined {
    const name = this.entries.get(scope)?.spec.name;
    return name === undefined ? undefined : this.options.queryRegistry?.[name];
  }

  stop(): void {
    this.running = false;
    this.requestAbort.abort();
    this.nextFlush.clear();
    this.unasked.retry.reset();
    this.queryOutcomes.stop();
    this.reconcileTick.stop();
    this.checks.stop();
    this.pending = null;
    this.tables.stop();
    for (const dispose of this.disposers.splice(0)) dispose();
    for (const entry of this.entries.values()) entry.generation += 1;
    this.waiters.nothingToSweep();
    assert.ok(!this.running && this.pending === null, 'runtime stopped');
  }

  async stopAndDrain(): Promise<void> {
    this.stop();
    await this.release.savesDone();
    await this.waiters.untilIdle();
  }

  reset(): void {
    for (const entry of this.entries.values()) resetSweepEntry(entry);
    this.reconcileTick.reset();
    this.checks.reset();
  }

  wakeAll(): void {
    this.enqueue('all');
  }

  fenceAcknowledged(change: SavedChange): void {
    this.reconcileTick.saved();
    this.ackFence.acknowledged(change);
  }

  wakeAllAndDrain(): Promise<void> {
    if (!this.canWake()) return Promise.resolve();
    this.enqueue('all');
    return this.waiters.untilSwept();
  }

  async wakeChangedAndDrain(): Promise<void> {
    if (!this.canWake()) return;
    if (!this.checks.canLook()) return this.wakeAllAndDrain();
    await this.checks.catchUp();
    await this.waiters.untilSwept();
  }

  async wakeAfterRefusal(): Promise<void> {
    if (!this.foregrounded) return this.enqueue('all');
    await this.wakeChangedAndDrain();
    await this.leftovers.forgetUnshown();
  }

  wakeScopes(scopes: readonly string[]): void {
    if (scopes.length > 0) this.enqueue(scopes);
  }

  refreshStale(scope: string): void {
    const query = this.queryOf(scope);
    if (query === undefined || isResultQuery(query)) this.enqueue([scope]);
    else this.checks.check([scope]);
  }

  sourcesOf(scope: string): readonly string[] | null {
    return this.tables.sourcesOf(scope);
  }

  listActive(): readonly ActiveSubscription[] {
    return activeSubscriptions(this.entries);
  }

  onSubscriptionsChange(cb: () => void): () => void {
    return this.changes.add(cb);
  }

  setAfterSweep(cb: ((scopes: readonly string[]) => void) | null): void {
    assert.ok(cb === null || typeof cb === 'function', 'invalid afterSweep');
    this.afterSweep = cb;
  }

  waitForScopes(scopes?: readonly string[]): Promise<void> {
    return waitForFirstAnswers(this.entries, scopes);
  }

  subscribe(spec: QuerySubscriptionSpec): QuerySubscription {
    const entry = this.ensureEntry(spec);
    entry.refs += 1;
    entry.stopped = false;
    const stopWatching = watch(entry, spec, this.demand);
    this.checks.somethingHappened();
    // Keep the saved result and hash, but a failed recheck still needs a retry.
    if (spec.asksAgain && 'version' in spec) this.checks.forget(entry.scope);
    if (spec.asksAgain) this.enqueue([entry.scope]);
    else if (this.running && isUnasked(entry)) this.checks.check([entry.scope]);
    this.changes.emit();
    const stopNotice =
      spec.onQueryNotice &&
      this.queryOutcomes.subscribe(entry.scope, spec.onQueryNotice);
    return {
      waitForFirstSync: () => entry.firstSync,
      unsubscribe: () => {
        stopNotice?.();
        stopWatching();
        this.unsubscribe(entry);
      },
    };
  }

  private canWake(): boolean {
    const visible = this.lifecycle.isForeground();
    const reachable = this.lifecycle.isOnline() && this.demand.isNeeded();
    return this.running && visible && this.foregrounded && reachable;
  }

  private onLifecycle(event: AppLifecycleEvent): void {
    assert.oneOf(
      event,
      ['foreground', 'background', 'online', 'offline'] as const,
      'invalid subscription lifecycle event'
    );
    if (event === 'foreground') {
      this.foregrounded = true;
      this.catchUp(this.isFresh());
    } else if (event === 'online') {
      if (this.foregrounded) this.catchUp(false);
    } else {
      if (event === 'background') this.foregrounded = false;
      this.nextFlush.clear();
    }
  }

  private catchUp(isFresh: boolean): void {
    this.reconcileTick.start();
    if (!this.checks.resume(isFresh)) this.wakeAll();
    if (this.pending !== null) this.scheduleFlush();
  }

  private isFresh(): boolean {
    return isForegroundSyncFresh({
      pushCovers: (scope) => this.checks.covers(scope),
      lastSyncedAtMs: this.lastSyncedAtMs,
      now: this.options.now,
      activeScopes: sweepEntries(this.entries).map((entry) => entry.scope),
    });
  }

  private async settleCurrent(scopes: readonly string[]): Promise<void> {
    const entries = sweepEntries(this.entries, new Set(scopes));
    if (!this.running || entries.length === 0) return;
    this.options.onSweepStarted?.(entries.map((entry) => entry.scope));
    try {
      const ctx = this.sweepContext();
      this.checks.lost(await settleAsCurrent(ctx, entries, this.checks));
    } catch (error) {
      this.options.onError(error);
      this.enqueue(scopes);
    }
  }

  private ensureEntry(spec: QuerySubscriptionSpec): Entry {
    const key = scopeOfSpec(spec, this.options.actorId());
    const existing = this.entries.get(key);
    if (existing !== undefined) return existing;
    const entry = createSweepEntry(spec, key);
    this.entries.set(key, entry);
    this.changes.emit();
    return entry;
  }

  private unsubscribe(entry: Entry): void {
    entry.refs = Math.max(0, entry.refs - 1);
    if (entry.refs > 0) return;
    entry.generation += 1;
    this.entries.delete(entry.scope);
    this.queryOutcomes.remove(entry.scope);
    this.reconcileTick.forget(entry.scope);
    this.activity.forget(entry.scope);
    this.changes.emit();
    void detachScope(this.options.getMergeDeps(), entry.scope).catch(
      this.options.onError
    );
  }

  private enqueue(scopes: 'all' | Iterable<string>): void {
    assert.ok(
      scopes === 'all' || typeof scopes[Symbol.iterator] === 'function',
      'enqueue scopes must be all or iterable'
    );
    if (!this.running) return;
    this.pending = mergePending(this.pending, scopes);
    if (this.foregrounded) this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (!this.inFlight) this.nextFlush.schedule();
  }

  private async flushPending(): Promise<void> {
    assert.boolean(this.inFlight, 'inFlight must be boolean');
    if (!this.running || !this.foregrounded)
      return this.waiters.nothingToSweep();
    if (this.inFlight) return;
    const needed = this.demand.isNeeded();
    if (needed && !this.lifecycle.isOnline()) return;
    const pending = this.pending;
    if (pending === null) return this.waiters.nothingToSweep();
    this.pending = null;
    const active = leaveUnwatchedResults(
      sweepTargets(this.entries, pending),
      this.options.queryRegistry
    );
    if (active.length === 0) return this.waiters.nothingToSweep();
    if (needed) await this.runSweep(pending, active);
    else await this.settleOnDevice(active);
  }

  private async settleOnDevice(active: readonly Entry[]): Promise<void> {
    assert.nonEmptyArray(active, 'settleOnDevice requires active entries');
    this.inFlight = true;
    try {
      this.release.ask(await answerFromDevice(this.sweepContext(), active));
    } catch (error) {
      this.options.onError(error);
      this.demand.need('query:unreadable');
    } finally {
      this.endSweep(active);
    }
  }

  private async runSweep(
    pending: PendingSweep,
    active: readonly Entry[]
  ): Promise<void> {
    assert.nonEmptyArray(active, 'runSweep requires active entries');
    this.inFlight = true;
    this.inFlightScopes = active.map((entry) => entry.scope);
    this.ackFence.sweepStarted();
    const ctx = this.sweepContext();
    try {
      this.activity.begin(this.inFlightScopes);
      this.options.onSweepStarted?.(this.inFlightScopes.slice());
      const ask = () => runSubscriptionSweep(ctx, active);
      const forgetLeftovers = await this.leftovers.during(ask);
      if (!ctx.isRunning()) return;
      await forgetLeftovers(this.commitSweep(pending, active));
    } catch (error) {
      this.handleSweepError(ctx, error);
    } finally {
      this.endSweep(active);
    }
  }

  private commitSweep(
    pending: PendingSweep,
    active: readonly Entry[]
  ): readonly string[] {
    assert.nonEmptyArray(active, 'commitSweep requires active entries');
    this.unasked.retry.succeeded(pending === 'all');
    const answered = active
      .map(({ scope }) => scope)
      .filter((scope) => !this.queryOutcomes.failed(scope));
    if (answered.length === active.length)
      this.lastSyncedAtMs = this.options.now?.() ?? null;
    this.afterSweep?.(answered);
    return answered;
  }

  private handleSweepError(
    ctx: { readonly isRunning: () => boolean },
    error: unknown
  ): void {
    if (error === STOPPED_QUERY) return;
    if (ctx.isRunning()) this.markRetrying(this.unasked.retry.failed(error));
    this.options.onError(error);
  }

  private endSweep(asked: readonly Entry[]): void {
    assert.ok(this.inFlight, 'a sweep that ends had begun');
    this.activity.end(this.inFlightScopes);
    this.checks.asksEnded(this.inFlightScopes);
    this.inFlight = false;
    this.inFlightScopes = [];
    if (this.running) this.checks.check(wantedAgain(this.entries, asked));
    this.waiters.sweepEnded();
    if (this.pending !== null) this.scheduleFlush();
  }

  private markRetrying(retryAfterMs: number | null): void {
    if (retryAfterMs === null) return;
    for (const scope of this.inFlightScopes)
      this.activity.retry(scope, retryAfterMs);
  }
}
