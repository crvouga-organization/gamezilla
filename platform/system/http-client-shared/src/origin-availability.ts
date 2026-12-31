import { assert } from '@platform/assert-shared/singleton';
import type { Clock, Timers } from '@platform/clock-shared/types';

import { createDeadlineFetch } from './deadline-fetch';
import { HttpAbortError } from './http-abort-error';
import {
  jitteredBackoffMs,
  nextBackoffMs,
  probeHealthEndpoint,
} from './origin-health-probe';
import { hrefEquals, tryParseUrl } from './origin-href';
import type { HttpFetch } from './types';

export type OriginAvailabilityPhase = 'unavailable' | 'probing' | 'available';

type OriginAvailabilityKind = 'health' | 'always';

export type OriginAvailabilitySnapshot = {
  readonly phase: OriginAvailabilityPhase;
  readonly lastLatencyMs: number | null;
  readonly healthUrl: string;
  readonly notAskedYet?: boolean;
};

export type OriginAvailability = {
  readonly kind: OriginAvailabilityKind;
  getSnapshot(): OriginAvailabilitySnapshot;
  isKnownUnreachable(): boolean;
  subscribe(listener: () => void): () => void;
  start(): void;
  stop(): void;
  waitUntilAvailable(signal?: AbortSignal | null): Promise<void>;
  noteNetworkFailure(): void;
  noteSuccess(): void;
  isHealthProbeUrl(href: string): boolean;
  matchesOrigin(href: string): boolean;
  refresh(): Promise<void>;
};

export type CreateHealthOriginAvailabilityArgs = {
  readonly healthUrl: string;
  readonly fetch: HttpFetch;
  readonly timers: Timers;
  readonly clock: Clock;
  readonly initialBackoffMs?: number;
  readonly maxBackoffMs?: number;
  readonly random?: () => number;
  readonly onDeviceReturn?: (returned: () => void) => void;
  readonly startAfter?: Promise<void>;
  readonly provenByUseWithinMs?: number;
};

type Waiter = {
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
};

const DEFAULT_INITIAL_BACKOFF_MS = 1_000;
const DEFAULT_MAX_BACKOFF_MS = 60_000;
const ORIGIN_PHASES: readonly OriginAvailabilityPhase[] = [
  'unavailable',
  'probing',
  'available',
];

export function createAlwaysAvailableOrigin(args?: {
  readonly healthUrl?: string;
}): OriginAvailability {
  const healthUrl = args?.healthUrl ?? '';
  const snapshot: OriginAvailabilitySnapshot = {
    phase: 'available',
    lastLatencyMs: null,
    healthUrl,
  };
  return {
    kind: 'always',
    getSnapshot: () => snapshot,
    isKnownUnreachable: () => false,
    subscribe: () => () => undefined,
    start: () => undefined,
    stop: () => undefined,
    waitUntilAvailable: async () => undefined,
    noteNetworkFailure: () => undefined,
    noteSuccess: () => undefined,
    isHealthProbeUrl: () => false,
    matchesOrigin: () => false,
    refresh: async () => undefined,
  };
}

export function createHealthOriginAvailability(
  args: CreateHealthOriginAvailabilityArgs
): OriginAvailability {
  return new HealthOriginAvailability(args);
}

class HealthOriginAvailability implements OriginAvailability {
  readonly kind = 'health' as const;
  private readonly healthUrl: string;
  private readonly served: string | null;
  private readonly provenByUseWithinMs: number;
  private readonly fetchFn: HttpFetch;
  private readonly timers: Timers;
  private readonly clock: Clock;
  private readonly initialBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly random: (() => number) | undefined;
  private readonly listeners = new Set<() => void>();
  private readonly waiters = new Set<Waiter>();
  private phase: OriginAvailabilityPhase = 'unavailable';
  private lastLatencyMs: number | null = null;
  private lastCheckFailed = false;
  private snapshot: OriginAvailabilitySnapshot;
  private started = false;
  private held: boolean;
  private inFlight = false;
  private backoffMs: number;
  private timerHandle: unknown = null;
  private probeAbort: AbortController | null = null;
  private readonly onTimer: () => void;

  constructor(args: CreateHealthOriginAvailabilityArgs) {
    assert.defined(args.fetch, 'origin availability requires fetch');
    assert.defined(args.timers, 'origin availability requires timers');
    assert.defined(args.clock, 'origin availability requires clock');
    const initialBackoffMs =
      args.initialBackoffMs ?? DEFAULT_INITIAL_BACKOFF_MS;
    const maxBackoffMs = args.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
    assert.positive(
      initialBackoffMs,
      'origin availability initialBackoffMs must be positive'
    );
    assert.positive(
      maxBackoffMs,
      'origin availability maxBackoffMs must be positive'
    );
    this.healthUrl = args.healthUrl;
    this.provenByUseWithinMs = args.provenByUseWithinMs ?? 0;
    assert.nonNegative(
      this.provenByUseWithinMs,
      'the time for ordinary use to prove an origin must be non-negative'
    );
    this.held = args.startAfter !== undefined;
    void args.startAfter?.then(() => {
      this.held = false;
      this.notify();
      if (this.started) this.awaitProof();
    });
    this.fetchFn = createDeadlineFetch({
      fetch: args.fetch,
      timers: args.timers,
    });
    this.timers = args.timers;
    this.clock = args.clock;
    this.initialBackoffMs = initialBackoffMs;
    this.maxBackoffMs = maxBackoffMs;
    this.random = args.random;
    this.backoffMs = this.initialBackoffMs;
    const health = tryParseUrl(args.healthUrl);
    this.served = health === null ? null : new URL('.', health).href;
    this.snapshot = {
      phase: this.phase,
      lastLatencyMs: this.lastLatencyMs,
      healthUrl: this.healthUrl,
    };
    this.onTimer = () => {
      this.timerHandle = null;
      void this.runProbe({ silent: false });
    };
    args.onDeviceReturn?.(() => this.recheckAfterReturn());
  }

  private recheckAfterReturn(): void {
    assert.oneOf(
      this.phase,
      ORIGIN_PHASES,
      'origin availability phase must be valid'
    );
    if (!this.started || this.phase === 'available' || this.isUnproven())
      return;
    this.lastCheckFailed = false;
    void this.refresh();
  }

  getSnapshot(): OriginAvailabilitySnapshot {
    return this.snapshot;
  }

  isKnownUnreachable(): boolean {
    return this.lastCheckFailed;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  start(): void {
    if (this.started) return;
    assert.nonNegative(
      this.backoffMs,
      'origin availability backoff must be non-negative at start'
    );
    this.started = true;
    this.lastCheckFailed = false;
    if (this.phase === 'available') return;
    if (this.held) this.setPhase('probing');
    else this.awaitProof();
  }

  private awaitProof(): void {
    if (this.phase === 'available') return;
    if (this.provenByUseWithinMs > 0) this.setPhase('probing');
    this.scheduleProbe(this.provenByUseWithinMs);
  }

  private isUnproven(): boolean {
    return this.provenByUseWithinMs > 0 && !this.lastCheckFailed;
  }

  stop(): void {
    this.started = false;
    this.clearTimer();
    this.probeAbort?.abort();
    this.probeAbort = null;
    this.rejectWaiters(new HttpAbortError('Origin availability stopped'));
    assert.ok(
      !this.started && this.timerHandle === null,
      'stopped origin availability must clear active state'
    );
  }

  waitUntilAvailable(signal?: AbortSignal | null): Promise<void> {
    const abort = signal ?? undefined;
    if (abort?.aborted === true) {
      return Promise.reject(new HttpAbortError());
    }
    if (this.phase === 'available' || this.isUnproven())
      return Promise.resolve();
    return this.enqueueWaiter(abort);
  }

  noteNetworkFailure(): void {
    if (this.held || !this.started) return;
    if (this.phase !== 'available' && !this.isUnproven()) return;
    assert.nonNegative(
      this.initialBackoffMs,
      'origin availability initialBackoffMs must be non-negative'
    );
    this.backoffMs = this.initialBackoffMs;
    this.lastCheckFailed = true;
    this.setPhase('unavailable');
    if (this.started) this.scheduleProbe(0);
  }

  noteSuccess(): void {
    this.backoffMs = this.initialBackoffMs;
    this.lastCheckFailed = false;
    this.clearTimer();
    this.setPhase('available');
    this.resolveWaiters();
    assert.equals(
      this.phase,
      'available',
      'origin availability phase must be available after noteSuccess'
    );
  }

  isHealthProbeUrl(href: string): boolean {
    return hrefEquals(href, this.healthUrl);
  }

  matchesOrigin(href: string): boolean {
    if (this.served === null) return false;
    return (tryParseUrl(href)?.href ?? '').startsWith(this.served);
  }

  async refresh(): Promise<void> {
    if (!this.started) return;
    assert.positive(
      this.initialBackoffMs,
      'origin availability refresh requires positive initial backoff'
    );
    this.backoffMs = this.initialBackoffMs;
    this.clearTimer();
    await this.runProbe({ silent: this.phase === 'available' });
  }

  private enqueueWaiter(signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const waiter: Waiter = { resolve, reject };
      this.waiters.add(waiter);
      const onAbort = () => {
        this.waiters.delete(waiter);
        reject(new HttpAbortError());
      };
      if (signal === undefined) return;
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  private notify(): void {
    this.snapshot = {
      phase: this.phase,
      lastLatencyMs: this.lastLatencyMs,
      healthUrl: this.healthUrl,
      notAskedYet: this.held,
    };
    assert.equals(
      this.snapshot.phase,
      this.phase,
      'origin availability snapshot phase must match state'
    );
    for (const listener of this.listeners) listener();
  }

  private setPhase(phase: OriginAvailabilityPhase): void {
    assert.oneOf(
      phase,
      ORIGIN_PHASES,
      'origin availability phase must be valid'
    );
    if (this.phase === phase) {
      return;
    }
    this.phase = phase;
    this.notify();
  }

  private resolveWaiters(): void {
    const pending = [...this.waiters];
    this.waiters.clear();
    for (const waiter of pending) waiter.resolve();
  }

  private rejectWaiters(error: Error): void {
    const pending = [...this.waiters];
    this.waiters.clear();
    for (const waiter of pending) waiter.reject(error);
  }

  private clearTimer(): void {
    if (this.timerHandle === null) return;
    this.timers.clearTimeout(this.timerHandle);
    this.timerHandle = null;
    assert.equals(
      this.timerHandle,
      null,
      'origin availability timer handle must be cleared'
    );
  }

  private scheduleProbe(delayMs: number): void {
    assert.nonNegative(delayMs, 'probe schedule delay must be non-negative');
    this.clearTimer();
    if (!this.started || this.held || this.phase === 'available') return;
    if (delayMs <= 0) {
      if (this.inFlight) return;
      this.onTimer();
      return;
    }
    this.timerHandle = this.timers.setTimeout(this.onTimer, delayMs);
  }

  private async runProbe(args: { readonly silent: boolean }): Promise<void> {
    assert.boolean(args.silent, 'runProbe silent flag must be boolean');
    if (!this.started || this.held || this.inFlight) return;
    this.inFlight = true;
    if (!args.silent) this.setPhase('probing');
    this.probeAbort = new AbortController();
    try {
      await this.finishProbe(args.silent);
    } finally {
      this.inFlight = false;
      this.probeAbort = null;
    }
  }

  private async finishProbe(silent: boolean): Promise<void> {
    try {
      const result = await probeHealthEndpoint({
        healthUrl: this.healthUrl,
        fetch: this.fetchFn,
        clock: this.clock,
        ...(this.probeAbort !== null ? { signal: this.probeAbort.signal } : {}),
      });
      if (!this.started) return;
      this.applyProbeResult(result, silent);
    } catch {
      if (!this.started) return;
      this.onProbeFailure();
    }
  }

  private applyProbeResult(
    result: { ok: boolean; latencyMs: number },
    silent: boolean
  ): void {
    assert.boolean(result.ok, 'probe result ok must be boolean');
    assert.number(result.latencyMs, 'probe result latencyMs must be finite');
    if (result.ok) {
      this.lastLatencyMs = result.latencyMs;
      this.backoffMs = this.initialBackoffMs;
      this.lastCheckFailed = false;
      this.setPhase('available');
      this.resolveWaiters();
      this.notify();
      return;
    }
    if (silent && this.phase === 'available') {
      this.onProbeFailure();
      return;
    }
    this.onProbeFailure();
  }

  private onProbeFailure(): void {
    assert.nonNegative(
      this.backoffMs,
      'origin availability backoffMs must be non-negative'
    );
    this.lastLatencyMs = null;
    this.lastCheckFailed = true;
    this.setPhase('unavailable');
    const delay = jitteredBackoffMs(this.backoffMs, this.random);
    this.backoffMs = nextBackoffMs(this.backoffMs, this.maxBackoffMs);
    if (this.started) this.scheduleProbe(delay);
  }
}
