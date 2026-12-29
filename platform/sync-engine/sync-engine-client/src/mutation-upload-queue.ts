import { SpanStatusCode } from '@opentelemetry/api';
import { assert } from '@platform/assert-shared/singleton';
import { boundedAttemptsAsync } from '@platform/async-shared/bounded-iteration';
import type { Timers } from '@platform/clock-shared/types';
import { isHttpAbortError } from '@platform/http-client-shared/errors';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { ATTR } from '@platform/observability-shared/attributes';
import { events } from '@platform/observability-shared/events';
import { withSpan } from '@platform/observability-shared/span';
import sql, { join } from '@platform/sql-shared/sql';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { MAX_MUTATIONS_BATCH } from '@platform/sync-engine-shared/bounds';
import { mutationOriginLink } from '@platform/sync-engine-shared/mutation-observability';
import type {
  MutationBatchResponse,
  MutationRequestItem,
} from '@platform/sync-engine-shared/v2';
import {
  createKeptChanges,
  type KeptChanges,
  type KeptChangesOptions,
} from '@platform/sync-engine-snapshots-client/kept-changes';
import { raceUntilAborted } from '@platform/sync-engine-snapshots-client/race-until-aborted';
import {
  readPending,
  type StoredMutation,
  toWireRow,
} from '@platform/sync-engine-snapshots-client/stored-mutation-rows';
import {
  endWaiting,
  MAX_SENT_TOGETHER,
  restMs,
  sealChanges,
  sentTogether,
} from '@platform/sync-engine-snapshots-client/waiting-changes';
import { SyncHttpPayloadTooLargeError } from '@platform/sync-engine-wire-client/sync-http-payload-too-large-error';
import { parseRateLimitRetryMs } from '@platform/sync-engine-wire-client/sync-http-rate-limit-error';
import { prepareUpload } from '@platform/sync-engine-wire-client/sync-wire-client';
import { oversizedVerdict } from '@platform/sync-engine-wire-client/valid-mutation-response';
import {
  applyUploadResult,
  type UploadResultOptions,
} from './apply-upload-result';
import { MutationRetries } from './cancel-unaccepted-mutation';
import { createPendingChangeTiming } from './sync-reachability';

export { storeRejection } from '@platform/sync-engine-snapshots-client/mutation-status';

const BATCH_LIMIT = Math.min(MAX_SENT_TOGETHER, MAX_MUTATIONS_BATCH);
const IDLE_DELAY_MS = 100;
const BACKGROUND_IDLE_DELAY_MS = 10_000;
const ERROR_DELAY_MS = 2_000;
const MAX_ERROR_DELAY_MS = 10_000;
const QUEUE_LOOP_TURNS = Number.MAX_SAFE_INTEGER;

export type MutationUploadRow = MutationRequestItem;

export type MutationUploadResult = MutationBatchResponse;

export function retainsLocalRowsOnRejection(
  mutation: { readonly retainRowsOnRejection?: boolean | undefined } | undefined
): boolean {
  return mutation?.retainRowsOnRejection === true;
}

export type MutationUploadQueueOptions = KeptChangesOptions &
  UploadResultOptions & {
    readonly postBatch: (
      mutations: readonly MutationUploadRow[]
    ) => Promise<unknown>;
    readonly requiresOnline?: ((name: string) => Promise<boolean>) | undefined;
    readonly timers: Timers;
    readonly lifecycle?: AppLifecycle | undefined;
    readonly now: () => number;
    readonly random?: (() => number) | undefined;
    readonly waitUntilAvailable?:
      | ((signal?: AbortSignal | null) => Promise<void>)
      | undefined;
  };

async function recordRejectionSpans(
  pending: readonly StoredMutation[],
  result: MutationBatchResponse
): Promise<void> {
  for (const verdict of result.verdicts) {
    if (verdict.status !== 'rejected') continue;
    const origin = pending.find((row) => row.id === verdict.mutationId);
    const link =
      origin === undefined
        ? undefined
        : mutationOriginLink(
            origin.origin_traceparent,
            origin.created_at,
            verdict.mutationId
          );
    await withSpan(
      'mutation.rejected',
      (span) => {
        events.mutationRejected(span, verdict.mutationId);
        span.setStatus({ code: SpanStatusCode.ERROR, message: verdict.code });
      },
      { [ATTR.APP_MUTATION_ID]: verdict.mutationId },
      link === undefined ? undefined : { links: [link] }
    );
  }
}

export class MutationUploadQueue {
  private running = false;
  private loopPromise: Promise<void> | null = null;
  private wakeWaiter: (() => void) | null = null;
  private pendingWake = false;
  private availabilityAbort: AbortController | null = null;
  private errorAttempts = 0;
  private online = true;
  private disposeLifecycle: (() => void) | null = null;
  private disposeKept: (() => void) | null = null;
  private batchLimit = BATCH_LIMIT;
  private restMs = 0;
  private readonly sending = new Set<string>();
  private readonly retries: MutationRetries;
  private readonly heldBack = new Set<string>();
  private readonly kept: KeptChanges;
  private readonly timers: Timers;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly waited: ReturnType<typeof createPendingChangeTiming>;

  constructor(private readonly options: MutationUploadQueueOptions) {
    assert.defined(options.db, 'mutation upload queue requires db');
    assert.defined(options.timers, 'mutation upload queue requires timers');
    this.retries = new MutationRetries(options);
    this.kept = createKeptChanges(options);
    this.timers = options.timers;
    this.now = options.now;
    this.random = options.random ?? (() => 0);
    this.waited = createPendingChangeTiming(options.now);
  }

  start(): void {
    assert.defined(this.options.db, 'mutation upload queue requires db');
    if (this.running) return;
    this.running = true;
    this.availabilityAbort = new AbortController();
    this.online = this.options.lifecycle?.isOnline() ?? true;
    this.noteSendable();
    this.disposeKept = this.kept.onNeeded(() => {
      this.noteSendable();
      void this.shareWaiting();
    });
    this.disposeLifecycle =
      this.options.lifecycle?.subscribe((event) => {
        if (event === 'online' || event === 'offline')
          this.setOnline(event === 'online');
        if (event === 'foreground') this.wake();
        if (event === 'online' || event === 'background')
          void this.shareWaiting();
      }) ?? null;
    void this.shareWaiting();
    this.loopPromise = this.runLoop();
  }

  async stop(): Promise<void> {
    this.running = false;
    this.disposeLifecycle?.();
    this.disposeLifecycle = null;
    this.disposeKept?.();
    this.disposeKept = null;
    this.pendingWake = true;
    this.availabilityAbort?.abort();
    this.wakeWaiter?.();
    await this.loopPromise;
    await this.retries.withdrawStopped();
    this.loopPromise = null;
    assert.ok(!this.running && this.loopPromise === null, 'queue stopped');
  }

  wake(): void {
    assert.defined(this.timers, 'upload queue requires initialized timers');
    this.pendingWake = true;
    this.wakeWaiter?.();
  }

  async shareWaiting(): Promise<void> {
    assert.defined(this.options.db, 'sharing waiting changes requires db');
    const { db, bus, clientId, onError } = this.options;
    try {
      if (await endWaiting(db, clientId(), this.now()))
        bus.emit(['sync_engine_mutations']);
    } catch (error) {
      onError(error);
    }
    this.wake();
  }

  async rejectLocally(
    mutationIds: readonly string[],
    refusal: { readonly code: string; readonly message: string }
  ): Promise<void> {
    if (mutationIds.length === 0) return;
    const rows = await this.options.db.query(sql<StoredMutation>`
      SELECT id, name, args, client_id, seq, created_at, origin_traceparent,
        origin_session_id, origin_build_sha
      FROM sync_engine_mutations
      WHERE id IN (${join(mutationIds.map((id) => sql`${id}`))})
        AND deleted_at IS NULL
      ORDER BY seq ASC
    `);
    if (rows.length === 0) return;
    const verdicts = rows.map((row) => ({
      mutationId: row.id,
      status: 'rejected' as const,
      ...refusal,
    }));
    const ack = { ok: true as const, serverTimeMs: this.now(), ackSeq: 0 };
    await this.settle(rows, { ...ack, verdicts });
  }

  private async settle(
    pending: readonly StoredMutation[],
    result: unknown
  ): Promise<MutationBatchResponse> {
    assert.nonEmptyArray(pending, 'an answer belongs to sent changes');
    const applied = await applyUploadResult(
      this.options,
      pending,
      result,
      this.now
    );
    await recordRejectionSpans(pending, applied);
    return applied;
  }

  private setOnline(value: boolean): void {
    assert.boolean(value, 'online status must be boolean');
    if (this.online === value) return;
    this.online = value;
    this.errorAttempts = 0;
    if (value) this.noteSendable();
    else this.waited.blocked();
    if (!value) {
      this.availabilityAbort?.abort();
      this.availabilityAbort = new AbortController();
    }
    this.wake();
  }

  private async waitForOnline(): Promise<void> {
    assert.boolean(this.online, 'upload queue online state must be boolean');
    if (!this.running || this.online) return;
    await new Promise<void>((resolve) => {
      this.wakeWaiter = () => {
        this.wakeWaiter = null;
        resolve();
      };
    });
  }

  private noteSendable(): void {
    assert.boolean(this.online, 'upload queue online state must be boolean');
    if (this.online && this.kept.isNeeded()) this.waited.sendable();
  }

  private idleDelayMs(): number {
    if (this.restMs > 0) return Math.min(this.restMs, BACKGROUND_IDLE_DELAY_MS);
    const foreground = this.options.lifecycle?.isForeground() ?? true;
    return foreground && this.kept.isNeeded()
      ? IDLE_DELAY_MS
      : BACKGROUND_IDLE_DELAY_MS;
  }

  private consumePendingWake(): boolean {
    assert.boolean(this.pendingWake, 'pendingWake flag must be boolean');
    if (!this.pendingWake) return false;
    this.pendingWake = false;
    return true;
  }

  private async wait(ms: number): Promise<void> {
    assert.nonNegative(ms, 'upload queue wait duration must be non-negative');
    if (!this.running) return;
    if (this.consumePendingWake()) return;
    await new Promise<void>((resolve) => {
      const timer = this.timers.setTimeout(() => {
        this.wakeWaiter = null;
        resolve();
      }, ms);
      this.wakeWaiter = () => {
        this.timers.clearTimeout(timer);
        this.wakeWaiter = null;
        this.pendingWake = false;
        resolve();
      };
    });
  }

  private errorBackoffMs(error: unknown): number {
    const rateMs = parseRateLimitRetryMs(error);
    if (rateMs !== null) return rateMs;
    const base = ERROR_DELAY_MS * 2 ** Math.min(this.errorAttempts, 5);
    const capped = Math.min(MAX_ERROR_DELAY_MS, base);
    const jitter = this.random() * capped * 0.2;
    return Math.floor(capped + jitter);
  }

  private async refuseTooLarge(
    pending: readonly StoredMutation[]
  ): Promise<boolean> {
    if (pending.length > 1) {
      this.batchLimit = Math.max(1, Math.floor(pending.length / 2));
      return true;
    }
    const [row] = pending;
    assert.defined(row, 'oversized mutation batch is empty');
    const verdicts = [oversizedVerdict(row.id)];
    const ack = { ok: true as const, serverTimeMs: this.now(), verdicts };
    await this.settle([row], { ...ack, ackSeq: 0 });
    return true;
  }

  trackRetry(id: string, signal: AbortSignal): () => void {
    return this.retries.track(id, signal);
  }

  holdBack(mutationId: string): (() => void) | null {
    if (this.sending.has(mutationId)) return null;
    this.heldBack.add(mutationId);
    return () => {
      this.heldBack.delete(mutationId);
    };
  }

  private beginSending(pending: readonly StoredMutation[]): boolean {
    if (pending.some((row) => this.heldBack.has(row.id))) return false;
    for (const row of pending) this.sending.add(row.id);
    return true;
  }

  private async readQueued(): Promise<readonly StoredMutation[]> {
    const pending = await readPending(
      this.options.db,
      this.options.clientId(),
      BATCH_LIMIT
    );
    assert.ok(
      pending.length <= BATCH_LIMIT,
      'pending mutation batch read bound'
    );
    if (pending.length === 0) this.waited.drained();
    this.restMs = restMs(pending, this.now());
    if (this.restMs > 0) return [];
    const queued = sentTogether(pending).slice(0, this.batchLimit);
    const requiresOnline = this.options.requiresOnline;
    if (queued.length < 2 || !requiresOnline) return queued;
    for (const [index, row] of queued.entries()) {
      if (await requiresOnline(row.name))
        return queued.slice(0, Math.max(1, index));
    }
    return queued;
  }

  private mayStartSending(signal: AbortSignal | null): boolean {
    return this.running && this.online && signal?.aborted !== true;
  }

  private async drainOnce(): Promise<boolean> {
    const signal = this.availabilityAbort?.signal ?? null;
    const queued = await sealChanges(this.options.db, await this.readQueued());
    if (queued.length === 0) return false;
    const wire = await prepareUpload(queued.map(toWireRow), signal);
    if (wire === null) return false;
    if (wire.length === 0) return this.refuseTooLarge(queued.slice(0, 1));
    const pending = queued.slice(0, wire.length);
    await this.options.waitUntilAvailable?.(signal);
    if (await this.retries.refreshPending(pending)) return true;
    if (!this.mayStartSending(signal)) return false;
    if (pending.some((row) => this.retries.stopped(row.id))) {
      await this.retries.withdrawStopped();
      return true;
    }
    if (!this.beginSending(pending)) return false;
    try {
      return await this.flush(pending, wire, signal);
    } finally {
      for (const row of pending) this.sending.delete(row.id);
    }
  }

  private async flush(
    pending: readonly StoredMutation[],
    wire: readonly MutationUploadRow[],
    signal: AbortSignal | null
  ): Promise<boolean> {
    assert.nonEmptyArray(pending, 'flush requires pending mutations');
    assert.equals(wire.length, pending.length, 'wire batch size mismatch');
    this.waited.sending(pending);
    const links = pending.flatMap((row) => {
      if (row.origin_traceparent === null) return [];
      const link = mutationOriginLink(
        row.origin_traceparent,
        row.created_at,
        row.id
      );
      return link === undefined ? [] : [link];
    });
    return withSpan(
      'sync.batch.flush',
      async (span) => {
        for (const row of pending) events.mutationSent(span, row.id);
        const result = await raceUntilAborted(
          this.options.postBatch(wire),
          signal
        ).catch((error: unknown) => {
          if (error instanceof SyncHttpPayloadTooLargeError)
            return 'too_large' as const;
          throw error;
        });
        if (result === 'too_large') return this.refuseTooLarge(pending);
        if (result === null || !this.running) return false;
        const applied = await this.settle(pending, result);
        this.waited.acknowledged(applied.verdicts.map((v) => v.mutationId));
        events.syncClockSkewObserved(span, applied.serverTimeMs - this.now());
        for (const verdict of applied.verdicts) {
          events.mutationAcked(span, verdict.mutationId);
        }
        events.syncBatchFlushed(span, pending.length);
        this.errorAttempts = 0;
        this.batchLimit = BATCH_LIMIT;
        return true;
      },
      { [ATTR.APP_SYNC_BATCH_SIZE]: pending.length },
      links.length === 0 ? undefined : { links }
    );
  }

  private async runLoop(): Promise<void> {
    await boundedAttemptsAsync(QUEUE_LOOP_TURNS, async () =>
      (await this.runTurn()) ? undefined : true
    );
  }

  private async runTurn(): Promise<boolean> {
    if (!this.running) return false;
    assert.defined(this.options.onError, 'turn requires onError');
    if (!this.online) {
      await this.retries.withdrawStopped().catch(this.options.onError);
      await this.waitForOnline();
      return this.running;
    }
    this.restMs = 0;
    try {
      this.consumePendingWake();
      const kept = !this.kept.isNeeded() && (await this.kept.keepsAll());
      const uploaded = !kept && (await this.drainOnce());
      if (!uploaded) await this.wait(this.idleDelayMs());
    } catch (error) {
      await this.recoverUploadError(error);
    }
    return this.running;
  }

  private async waitForOriginRecovery(): Promise<boolean> {
    this.waited.blocked();
    try {
      await this.options.waitUntilAvailable?.(this.availabilityAbort?.signal);
      if (this.online) this.waited.sendable();
      return this.running;
    } catch (error) {
      if (isHttpAbortError(error)) return this.running;
      throw error;
    }
  }

  private async recoverUploadError(error: unknown): Promise<boolean> {
    assert.nonNegativeInteger(this.errorAttempts, 'non-negative attempts');
    if (!this.running) return false;
    if (!this.online) return true;
    this.options.onError(error);
    this.pendingWake = false;
    if (
      error instanceof HttpNetworkError &&
      this.options.waitUntilAvailable !== undefined
    )
      return this.waitForOriginRecovery();
    this.errorAttempts += 1;
    await this.wait(this.errorBackoffMs(error));
    return this.running;
  }
}
