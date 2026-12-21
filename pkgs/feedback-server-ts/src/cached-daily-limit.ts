import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import {
  DAILY_BUG_REPORT_LIMIT,
  type DailyBugReportLimit,
} from '@pkgs/feedback-shared-ts/bug-report';

const ANON_ID_HEADER = 'x-anon-id';
const TRUST_CACHE_TTL_MS = 5 * 60_000;
const TRUST_CACHE_MAX = 128;

type CacheEntry = {
  readonly limit: number | null;
  readonly expiresAt: number;
};

const trustCaches = new WeakMap<object, Map<string, CacheEntry>>();

function cacheFor(scope: object): Map<string, CacheEntry> {
  let cache = trustCaches.get(scope);
  if (!cache) {
    cache = new Map();
    trustCaches.set(scope, cache);
  }
  return cache;
}

async function credentialKey(
  authorization: string,
  deviceId: string
): Promise<string> {
  const bytes = new TextEncoder().encode(`${authorization}\0${deviceId}`);
  const buffer = await crypto.subtle.digest('SHA-256', bytes);
  assert.equals(buffer.byteLength, 32, 'SHA-256 digest must be 32 bytes');
  const digest = new Uint8Array(buffer, 0, buffer.byteLength);
  let hex = '';
  for (const byte of digest) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

function writeCache(
  cache: Map<string, CacheEntry>,
  key: string,
  limit: number | null,
  expiresAt: number
): void {
  if (cache.size >= TRUST_CACHE_MAX && !cache.has(key)) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { limit, expiresAt });
}

type CachedDailyLimitOptions = {
  readonly scope: object;
  readonly now: () => number;
  readonly timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  readonly timeoutMs: number;
  readonly ttlMs?: number;
  readonly guestLimit?: DailyBugReportLimit;
  readonly waitUntil?: (work: Promise<unknown>) => void;
  readonly lookup: (
    authorization: string,
    deviceId: string
  ) => Promise<DailyBugReportLimit>;
};

export function createCachedDailyLimit(options: CachedDailyLimitOptions) {
  const ttlMs = options.ttlMs ?? TRUST_CACHE_TTL_MS;
  const guestLimit = options.guestLimit ?? DAILY_BUG_REPORT_LIMIT;
  return async (request: Request): Promise<DailyBugReportLimit> => {
    const authorization = request.headers.get('Authorization');
    const deviceId = request.headers.get(ANON_ID_HEADER);
    if (!authorization?.startsWith('Bearer ') || !deviceId) return guestLimit;
    const cache = cacheFor(options.scope);
    const key = await credentialKey(authorization, deviceId);
    const cached = cache.get(key);
    if (cached !== undefined) {
      if (cached.expiresAt > options.now()) return cached.limit;
      cache.delete(key);
    }
    const pending = new Promise<DailyBugReportLimit>((resolve, reject) => {
      const handle = options.timers.setTimeout(
        () => resolve('unknown'),
        options.timeoutMs
      );
      options
        .lookup(authorization, deviceId)
        .then((limit) => {
          if (limit !== 'unknown') {
            writeCache(cache, key, limit, options.now() + ttlMs);
          }
          resolve(limit);
        }, reject)
        .finally(() => options.timers.clearTimeout(handle));
    });
    options.waitUntil?.(
      pending.then(
        () => undefined,
        () => undefined
      )
    );
    return pending;
  };
}
