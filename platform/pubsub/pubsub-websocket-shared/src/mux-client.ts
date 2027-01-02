import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import type {
  LiveRequest,
  PubSubMux,
  PubSubMuxAuthRevoked,
  PubSubMuxFallbackReason,
  PubSubMuxObsFrame,
  PubSubMuxSyncHttpDetailedResult,
  PubSubMuxSyncHttpInput,
  PubSubMuxSyncRequest,
  PubSubMuxSyncResult,
  PubSubMuxUnavailableReason,
} from '@platform/pubsub-shared/interface';
import {
  frameBytesAtMost,
  MAX_MUX_REBIND_BYTES,
  MAX_MUX_SYNC_BYTES,
  MAX_MUX_TELEMETRY_BYTES,
} from './frame-limits';
import { encodeFrame } from './wire';

const DEFAULT_MUX_REQUEST_TIMEOUT_MS = 10_000;
const UNAVAILABLE = { kind: 'http', reason: 'unavailable' } as const;
const REVOCATION_REASONS = new Set<string>([
  'revoked',
  'session_revoked',
  'account_withdrawn',
  'account_erased',
  'signed_out',
  'identity_unlinked',
  'permissions_changed',
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function muxOpFor(input: PubSubMuxSyncHttpInput): 'sync.q' | 'sync.m' | null {
  if (input.path === input.queryPath) return 'sync.q';
  return input.path === input.mutationsPath ? 'sync.m' : null;
}

function parseSmallBatch(
  body: string | Uint8Array | undefined
): Record<string, unknown> | null {
  if (typeof body !== 'string' || !frameBytesAtMost(body, MAX_MUX_SYNC_BYTES)) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(body);
    return isPlainRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function toMuxResponse(reply: PubSubMuxSyncResult): Response | null {
  if (reply.kind === 'http') return null;
  if (reply.kind === 'revoked') {
    return new Response(
      JSON.stringify({
        reason: REVOCATION_REASONS.has(reply.reason) ? 'revoked' : 'expired',
      }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }
  return new Response(JSON.stringify(reply.results), {
    status: reply.status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export type MuxSocketTarget = {
  readonly send: (raw: string) => void;
};

type SettledSync = {
  readonly result: PubSubMuxSyncResult;
  readonly rebind: boolean;
};

type PendingMuxRequest = {
  readonly resolve: (settled: SettledSync) => void;
  readonly timer: unknown;
  readonly live: MuxSocketTarget;
  readonly sentRebindEpoch: number;
  requestPhase?: 'checking' | 'sent';
  detachAbort?: () => void;
};

type RequestCheck = {
  readonly port: LiveRequest;
  readonly credentials: () => Promise<Readonly<Record<string, string>>>;
  readonly signal: AbortSignal | undefined;
};

function sameCredentials(
  query: URLSearchParams,
  current: Readonly<Record<string, string>>
): boolean {
  const entries = Object.entries(current);
  return (
    entries.length === query.size &&
    entries.every(([key, value]) => query.get(key) === value)
  );
}

export class MuxClientController {
  private readonly pending = new Map<string, PendingMuxRequest>();
  private readonly obsFullListeners = new Set<() => void>();
  private readonly authRevokedListeners = new Set<
    (event: PubSubMuxAuthRevoked) => void
  >();
  private readonly lastReboundToken = new WeakMap<MuxSocketTarget, string>();
  private readonly rebindEpoch = new WeakMap<MuxSocketTarget, number>();
  private readonly bindings = new WeakMap<
    MuxSocketTarget,
    { readonly query: URLSearchParams; port?: LiveRequest }
  >();
  private nextId = 0;

  constructor(
    private readonly deps: {
      readonly timers: Timers;
      readonly logger: Logger;
      readonly isClosed: () => boolean;
      readonly activeLive: () => MuxSocketTarget | null;
      readonly settledLive?: () => MuxSocketTarget | null;
      readonly unavailableReason?: () => PubSubMuxUnavailableReason;
    }
  ) {
    assert.ok(
      typeof deps.activeLive === 'function',
      'MuxClientController: activeLive must be a function'
    );
  }

  readonly client: PubSubMux = {
    isEnabled: () => this.deps.activeLive() !== null,
    unavailableReason: () => this.deps.unavailableReason?.() ?? 'cold_start',
    syncRequest: (request, options) => this.sendSync(request, options),
    syncHttp: (input) =>
      this.sendSyncHttpDetailed(input).then((result) =>
        result.kind === 'response' ? result.response : null
      ),
    syncHttpDetailed: (input) => this.sendSyncHttpDetailed(input),
    sendObs: (frame) => this.sendObs(frame),
    rebindAuth: (token) => this.sendRebind(token),
    onObsFull: (listener) => this.subscribe(this.obsFullListeners, listener),
    onAuthRevoked: (listener) =>
      this.subscribe(this.authRevokedListeners, listener),
  };

  opened(live: MuxSocketTarget, query: URLSearchParams): void {
    this.bindings.set(live, { query });
  }

  get liveRequest(): LiveRequest | undefined {
    const live = (this.deps.settledLive ?? this.deps.activeLive)();
    return live === null ? undefined : this.bindings.get(live)?.port;
  }

  grantRequests(
    live: MuxSocketTarget,
    names: readonly string[] | undefined,
    credentials: RequestCheck['credentials']
  ): void {
    const binding = this.bindings.get(live);
    if (binding === undefined) return;
    if (names === undefined || binding.port !== undefined) {
      this.bindings.delete(live);
      return;
    }
    const supports = (name: string) =>
      this.liveRequest === port && names.includes(name);
    const port: LiveRequest = {
      supports,
      send: (name, payload, options) => {
        const signal = options?.signal;
        if (
          !supports(name) ||
          signal?.aborted ||
          !isPlainRecord(payload) ||
          typeof payload['toJSON'] === 'function'
        )
          return Promise.resolve(UNAVAILABLE);
        return this.sendSync(
          { op: 'sync.m', batch: { [name]: payload } },
          options,
          { port, credentials, signal }
        );
      },
    };
    binding.port = port;
  }

  settleSync(
    id: string,
    result: PubSubMuxSyncResult,
    rebind = false,
    reply?: 'sync.qr' | 'sync.mr' | 'sync.http'
  ): void {
    const entry = this.pending.get(id);
    if (entry === undefined) return;
    if (reply && entry.requestPhase === 'checking') return;
    if (reply === 'sync.qr' && entry.requestPhase === 'sent') return;
    if (rebind) {
      if ((this.rebindEpoch.get(entry.live) ?? 0) === entry.sentRebindEpoch) {
        this.lastReboundToken.delete(entry.live);
      }
      if (entry.requestPhase !== undefined) {
        this.bindings.delete(entry.live);
      }
    }
    this.pending.delete(id);
    this.deps.timers.clearTimeout(entry.timer);
    entry.detachAbort?.();
    entry.resolve({ result, rebind });
  }

  failFor(live: MuxSocketTarget | null, result: PubSubMuxSyncResult): void {
    if (live !== null) this.bindings.delete(live);
    for (const [id, entry] of [...this.pending]) {
      if (live === null || entry.live === live) this.settleSync(id, result);
    }
  }

  notifyObsFull(): void {
    for (const listener of [...this.obsFullListeners]) {
      try {
        listener();
      } catch (error) {
        this.deps.logger.warn('onObsFull error contained', {
          error: String(error),
        });
      }
    }
  }

  notifyAuthRevoked(event: PubSubMuxAuthRevoked): void {
    for (const listener of [...this.authRevokedListeners]) {
      try {
        listener(event);
      } catch (error) {
        this.deps.logger.warn('onAuthRevoked error contained', {
          error: String(error),
        });
      }
    }
  }

  clear(live?: MuxSocketTarget): void {
    if (live !== undefined) this.bindings.delete(live);
    this.obsFullListeners.clear();
    this.authRevokedListeners.clear();
    this.failFor(null, { kind: 'http', reason: 'closed' });
  }

  private subscribe<T>(set: Set<T>, listener: T): () => void {
    if (this.deps.isClosed()) return () => undefined;
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }

  private shouldRetryRebind(
    live: MuxSocketTarget,
    bearer: string | null,
    settled: SettledSync
  ): boolean {
    return (
      settled.rebind &&
      settled.result.kind === 'http' &&
      bearer !== null &&
      bearer.length > 0 &&
      this.deps.activeLive() === live
    );
  }

  private fallbackReasonOf(settled: SettledSync): PubSubMuxFallbackReason {
    if (settled.rebind) return 'rebind';
    return settled.result.kind === 'http' ? settled.result.reason : 'busy';
  }

  private async sendSyncHttpDetailed(
    input: PubSubMuxSyncHttpInput
  ): Promise<PubSubMuxSyncHttpDetailedResult> {
    const live = this.deps.activeLive();
    if (live === null) return { kind: 'fallback', reason: 'unavailable' };
    if (input.method !== 'POST') return { kind: 'fallback', reason: 'busy' };
    const op = muxOpFor(input);
    if (op === null) return { kind: 'fallback', reason: 'busy' };
    const batch = parseSmallBatch(input.body);
    if (batch === null) return { kind: 'fallback', reason: 'too_large' };
    this.rebindIfRotated(live, input.bearer);
    const first = await this.sendSyncOutcome({ op, batch });
    if (!this.shouldRetryRebind(live, input.bearer, first)) {
      const response = toMuxResponse(first.result);
      return response !== null
        ? { kind: 'response', response }
        : { kind: 'fallback', reason: this.fallbackReasonOf(first) };
    }
    this.rebindIfRotated(live, input.bearer);
    const retry = await this.sendSyncOutcome({ op, batch });
    const response = toMuxResponse(retry.result);
    return response !== null
      ? { kind: 'response', response }
      : {
          kind: 'fallback',
          reason: retry.rebind ? 'rebind' : this.fallbackReasonOf(retry),
        };
  }

  private rebindIfRotated(live: MuxSocketTarget, bearer: string | null): void {
    if (bearer === null || bearer.length === 0) return;
    if (this.lastReboundToken.get(live) === bearer) return;
    this.sendRebind(bearer, live);
  }

  private sendSync(
    request: PubSubMuxSyncRequest,
    options?: { readonly timeoutMs?: number },
    check?: RequestCheck
  ): Promise<PubSubMuxSyncResult> {
    return this.sendSyncOutcome(request, options, check).then(
      (settled) => settled.result
    );
  }

  private sendSyncOutcome(
    request: PubSubMuxSyncRequest,
    options?: { readonly timeoutMs?: number },
    check?: RequestCheck
  ): Promise<SettledSync> {
    const live = this.deps.activeLive();
    if (live === null) {
      return Promise.resolve({
        result: { kind: 'http', reason: 'unavailable' },
        rebind: false,
      });
    }
    this.nextId += 1;
    const id = `m${String(this.nextId)}`;
    const encoded = encodeFrame({ ...request, id });
    if (!frameBytesAtMost(encoded, MAX_MUX_SYNC_BYTES)) {
      return Promise.resolve({
        result: { kind: 'http', reason: 'too_large' },
        rebind: false,
      });
    }
    const timeoutMs = options?.timeoutMs ?? DEFAULT_MUX_REQUEST_TIMEOUT_MS;
    assert.positive(
      timeoutMs,
      'WebSocketPubSub: mux timeoutMs must be positive'
    );
    return new Promise((resolve) => {
      const timer = this.deps.timers.setTimeout(() => {
        this.settleSync(id, { kind: 'http', reason: 'timeout' });
      }, timeoutMs);
      const entry: PendingMuxRequest = {
        resolve,
        timer,
        live,
        sentRebindEpoch: this.rebindEpoch.get(live) ?? 0,
      };
      this.pending.set(id, entry);
      if (!check) return this.transmitOrClose(id, live, encoded);
      entry.requestPhase = 'checking';
      const { signal } = check;
      if (signal) {
        const abort = () => this.settleSync(id, UNAVAILABLE);
        if (signal.aborted) return abort();
        signal.addEventListener('abort', abort, { once: true });
        entry.detachAbort = () => signal.removeEventListener('abort', abort);
      }
      void this.sendIfCurrent(id, encoded, check);
    });
  }

  private async sendIfCurrent(
    id: string,
    encoded: string,
    check: RequestCheck
  ): Promise<void> {
    try {
      const current = await check.credentials();
      const entry = this.pending.get(id);
      if (entry === undefined) return;
      const binding = this.bindings.get(entry.live);
      if (binding === undefined || this.liveRequest !== check.port)
        return this.settleSync(id, UNAVAILABLE);
      if (!sameCredentials(binding.query, current)) {
        this.bindings.delete(entry.live);
        return this.settleSync(id, UNAVAILABLE);
      }
      entry.requestPhase = 'sent';
      this.transmitOrClose(id, entry.live, encoded);
    } catch {
      this.settleSync(id, UNAVAILABLE);
    }
  }

  private transmitOrClose(
    id: string,
    live: MuxSocketTarget,
    encoded: string
  ): void {
    try {
      live.send(encoded);
    } catch {
      this.settleSync(id, { kind: 'http', reason: 'closed' });
    }
  }

  private sendObs(frame: PubSubMuxObsFrame): boolean {
    const live = this.deps.activeLive();
    if (live === null) return false;
    const encoded = encodeFrame(frame);
    if (!frameBytesAtMost(encoded, MAX_MUX_TELEMETRY_BYTES)) return false;
    return this.trySend(live, encoded);
  }

  private sendRebind(token: string, target?: MuxSocketTarget): boolean {
    if (token.length === 0) return false;
    const live = target ?? this.deps.activeLive();
    if (live === null) return false;
    const encoded = encodeFrame({ op: 'auth.rebind', token });
    if (!frameBytesAtMost(encoded, MAX_MUX_REBIND_BYTES)) return false;
    if (this.bindings.get(live)?.query.get('token') !== token)
      this.bindings.delete(live);
    if (!this.trySend(live, encoded)) return false;
    this.lastReboundToken.set(live, token);
    this.rebindEpoch.set(live, (this.rebindEpoch.get(live) ?? 0) + 1);
    return true;
  }

  private trySend(live: MuxSocketTarget, encoded: string): boolean {
    try {
      live.send(encoded);
      return true;
    } catch {
      return false;
    }
  }
}
