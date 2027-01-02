import { crash } from '@platform/assert-shared/crash';
import type { MuxClientFrame } from '@platform/pubsub-websocket-shared/wire';

export {
  frameBytesAtMost,
  MAX_CLIENT_FRAME_BYTES,
  MAX_MUX_REBIND_BYTES,
  MAX_MUX_SYNC_BYTES,
  MAX_MUX_TELEMETRY_BYTES,
} from '@platform/pubsub-websocket-shared/frame-limits';

const DEFAULT_MAX_CONCURRENT_MUX = 12;
export const MAX_CONCURRENT_MUX_LIMIT = 16;
export const MAX_SOCKET_MUX_IN_FLIGHT = 4;

type RateBucketKind = 'sync' | 'obs' | 'tel' | 'rebind' | 'grants';
type RateRule = { readonly limit: number; readonly windowMs: number };
type RateWindow = { count: number; resetAt: number };

const MUX_RATE_RULES: Readonly<Record<RateBucketKind, RateRule>> = {
  sync: { limit: 30, windowMs: 10_000 },
  obs: { limit: 6, windowMs: 10_000 },
  tel: { limit: 6, windowMs: 10_000 },
  rebind: { limit: 4, windowMs: 60_000 },
  grants: { limit: 12, windowMs: 60_000 },
};

function rateBucketOf(frame: MuxClientFrame): RateBucketKind {
  if (frame.op === 'sync.q' || frame.op === 'sync.m') return 'sync';
  if (frame.op === 'obs.tel') return 'tel';
  if (frame.op === 'auth.rebind') return 'rebind';
  if (frame.op === 'grants.refresh') return 'grants';
  return 'obs';
}

function clampMaxConcurrent(value: number | undefined): number {
  const raw = value ?? DEFAULT_MAX_CONCURRENT_MUX;
  if (!Number.isFinite(raw)) return DEFAULT_MAX_CONCURRENT_MUX;
  return Math.min(MAX_CONCURRENT_MUX_LIMIT, Math.max(1, Math.trunc(raw)));
}

export class MuxGate {
  private readonly maxConcurrent: number;
  private inFlight = 0;
  private readonly socketInFlight = new Map<string, number>();
  private readonly socketLimits = new Map<
    string,
    Partial<Record<RateBucketKind, RateWindow>>
  >();

  constructor(
    private readonly now: (() => number) | null,
    maxConcurrent?: number
  ) {
    crash(now === null || typeof now === 'function', 'mux gate clock');
    this.maxConcurrent = clampMaxConcurrent(maxConcurrent);
  }

  tryAcquire(connId: string, frame: MuxClientFrame): boolean {
    crash(connId.length > 0, 'mux gate connection id');
    if (!this.allowRate(connId, rateBucketOf(frame))) return false;
    const headroom = frame.op === 'auth.rebind' ? 1 : 0;
    if (this.inFlight >= this.maxConcurrent + headroom) return false;
    const current = this.socketInFlight.get(connId) ?? 0;
    if (current >= MAX_SOCKET_MUX_IN_FLIGHT + headroom) return false;
    this.inFlight += 1;
    this.socketInFlight.set(connId, current + 1);
    return true;
  }

  release(connId: string): void {
    crash(connId.length > 0, 'mux gate release connection id');
    this.inFlight = Math.max(0, this.inFlight - 1);
    const current = this.socketInFlight.get(connId) ?? 0;
    if (current <= 1) this.socketInFlight.delete(connId);
    else this.socketInFlight.set(connId, current - 1);
  }

  forget(connId: string): void {
    this.socketLimits.delete(connId);
    this.socketInFlight.delete(connId);
  }

  private allowRate(connId: string, kind: RateBucketKind): boolean {
    if (this.now === null) return false;
    const nowMs = this.now();
    const rule = MUX_RATE_RULES[kind];
    let buckets = this.socketLimits.get(connId);
    if (buckets === undefined) {
      buckets = {};
      this.socketLimits.set(connId, buckets);
    }
    const existing = buckets[kind];
    if (existing === undefined || existing.resetAt <= nowMs) {
      buckets[kind] = { count: 1, resetAt: nowMs + rule.windowMs };
      return true;
    }
    if (existing.count >= rule.limit) return false;
    existing.count += 1;
    return true;
  }
}
