import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import type {
  PubSubMux,
  PubSubMuxAuthRevoked,
  PubSubMuxObsFrame,
  PubSubMuxSyncHttpInput,
  PubSubMuxSyncRequest,
  PubSubMuxSyncResult,
} from '@platform/pubsub-shared/interface';
import {
  frameBytesAtMost,
  MAX_MUX_REBIND_BYTES,
  MAX_MUX_SYNC_BYTES,
  MAX_MUX_TELEMETRY_BYTES,
} from './frame-limits';
import { encodeFrame } from './wire';

const DEFAULT_MUX_REQUEST_TIMEOUT_MS = 10_000;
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

type PendingMuxRequest = {
  readonly resolve: (result: PubSubMuxSyncResult) => void;
  readonly timer: unknown;
  readonly live: MuxSocketTarget;
};

export class MuxClientController {
  private readonly pending = new Map<string, PendingMuxRequest>();
  private readonly obsFullListeners = new Set<() => void>();
  private readonly authRevokedListeners = new Set<
    (event: PubSubMuxAuthRevoked) => void
  >();
  private readonly lastReboundToken = new WeakMap<MuxSocketTarget, string>();
  private nextId = 0;

  constructor(
    private readonly deps: {
      readonly timers: Timers;
      readonly logger: Logger;
      readonly isClosed: () => boolean;
      readonly activeLive: () => MuxSocketTarget | null;
    }
  ) {
    assert.ok(
      typeof deps.activeLive === 'function',
      'MuxClientController: activeLive must be a function'
    );
  }

  readonly client: PubSubMux = {
    isEnabled: () => this.deps.activeLive() !== null,
    syncRequest: (request, options) => this.sendSync(request, options),
    syncHttp: (input) => this.sendSyncHttp(input),
    sendObs: (frame) => this.sendObs(frame),
    rebindAuth: (token) => this.sendRebind(token),
    onObsFull: (listener) => this.subscribe(this.obsFullListeners, listener),
    onAuthRevoked: (listener) =>
      this.subscribe(this.authRevokedListeners, listener),
  };

  settleSync(id: string, result: PubSubMuxSyncResult, rebind = false): void {
    const entry = this.pending.get(id);
    if (entry === undefined) return;
    if (rebind) this.lastReboundToken.delete(entry.live);
    this.pending.delete(id);
    this.deps.timers.clearTimeout(entry.timer);
    entry.resolve(result);
  }

  failFor(live: MuxSocketTarget | null, result: PubSubMuxSyncResult): void {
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

  clear(): void {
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

  private async sendSyncHttp(
    input: PubSubMuxSyncHttpInput
  ): Promise<Response | null> {
    const live = this.deps.activeLive();
    if (live === null || input.method !== 'POST') return null;
    const op = muxOpFor(input);
    const batch = op === null ? null : parseSmallBatch(input.body);
    if (op === null || batch === null) return null;
    this.rebindIfRotated(live, input.bearer);
    const reply = await this.sendSync({ op, batch });
    return toMuxResponse(reply);
  }

  private rebindIfRotated(live: MuxSocketTarget, bearer: string | null): void {
    if (bearer === null || bearer.length === 0) return;
    if (this.lastReboundToken.get(live) === bearer) return;
    this.sendRebind(bearer, live);
  }

  private sendSync(
    request: PubSubMuxSyncRequest,
    options?: { readonly timeoutMs?: number }
  ): Promise<PubSubMuxSyncResult> {
    const live = this.deps.activeLive();
    if (live === null) {
      return Promise.resolve({ kind: 'http', reason: 'unavailable' });
    }
    this.nextId += 1;
    const id = `m${String(this.nextId)}`;
    const encoded = encodeFrame({ ...request, id });
    if (!frameBytesAtMost(encoded, MAX_MUX_SYNC_BYTES)) {
      return Promise.resolve({ kind: 'http', reason: 'too_large' });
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
      this.pending.set(id, { resolve, timer, live });
      this.transmitOrClose(id, live, encoded);
    });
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
    if (!this.trySend(live, encoded)) return false;
    this.lastReboundToken.set(live, token);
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
