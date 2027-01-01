import { assert } from '@platform/assert-shared/singleton';
import type { PubSub } from '@platform/pubsub-shared/interface';
import { hubUpgradeRequest } from '@platform/pubsub-websocket-server/hub-upgrade';
import {
  askedDoor,
  doorbellHubName,
  doorbellTopic,
} from '@product/app-module-shared/doorbell';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import type { RateLimiterBinding } from '@product/auth-shared/api-worker-bindings';
import { type Context, Hono } from 'hono';

const ROUTE = '/pubsub/doorbell';
export const EDGE_RATE_LIMIT_PERIOD_SECONDS = 60;
const EDGE_RATE_LIMIT_KEY_BYTES = 16;
const RATE_WINDOW_MS = EDGE_RATE_LIMIT_PERIOD_SECONDS * 1_000;
const MAX_BUCKETS = 1_000;
const OVERFLOW_KEY = '__overflow__';
const LISTEN_IP_LIMIT = 30;
const LISTEN_DOOR_LIMIT = 20;
const LISTEN_GLOBAL_LIMIT = 600;
const RING_IP_LIMIT = 60;
const RING_DOOR_LIMIT = 20;
const RING_GLOBAL_LIMIT = 600;

type RateBucket = { count: number; resetAt: number };

class BoundedRateWindow {
  private readonly buckets = new Map<string, RateBucket>();

  constructor(private readonly limit: number) {
    assert.positiveInteger(limit, 'doorbell rate limit must be positive');
  }

  allow(key: string, nowMs: number): boolean {
    if (this.buckets.size >= MAX_BUCKETS && !this.buckets.has(key)) {
      for (const [entryKey, bucket] of this.buckets) {
        if (bucket.resetAt <= nowMs) this.buckets.delete(entryKey);
      }
    }
    const targetKey =
      this.buckets.size >= MAX_BUCKETS && !this.buckets.has(key)
        ? OVERFLOW_KEY
        : key;
    const existing = this.buckets.get(targetKey);
    if (existing === undefined || existing.resetAt <= nowMs) {
      this.buckets.set(targetKey, {
        count: 1,
        resetAt: nowMs + RATE_WINDOW_MS,
      });
      return true;
    }
    if (existing.count >= this.limit) return false;
    existing.count += 1;
    return true;
  }
}

type DoorbellLimits = {
  readonly ip: BoundedRateWindow;
  readonly door: BoundedRateWindow;
  readonly global: BoundedRateWindow;
};

function createDoorbellLimits(
  ipLimit: number,
  doorLimit: number,
  globalLimit: number
): DoorbellLimits {
  return {
    ip: new BoundedRateWindow(ipLimit),
    door: new BoundedRateWindow(doorLimit),
    global: new BoundedRateWindow(globalLimit),
  };
}

export function requestClientKey(c: Context<ApiHonoEnv>): string {
  const cfIp = c.req.header('cf-connecting-ip')?.trim() ?? '';
  if (cfIp.length > 0) return cfIp;
  const forwarded =
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
  return forwarded.length > 0 ? forwarded : 'anonymous';
}

async function hashRateLimitIdentity(raw: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(raw)
  );
  const bytes = new Uint8Array(digest, 0, EDGE_RATE_LIMIT_KEY_BYTES);
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

export async function allowEdgeRateLimit(
  limiter: RateLimiterBinding | undefined,
  scope: string,
  identity: string
): Promise<boolean> {
  assert.nonEmptyString(scope, 'edge rate limit scope must be non-empty');
  assert.nonEmptyString(identity, 'edge rate limit identity must be non-empty');
  if (limiter === undefined) return true;
  const key = `${scope}:${await hashRateLimitIdentity(identity)}`;
  try {
    const result = await limiter.limit({ key });
    return result.success;
  } catch {
    return true;
  }
}

async function checkRateLimit(input: {
  readonly c: Context<ApiHonoEnv>;
  readonly limits: DoorbellLimits;
  readonly scope: 'doorbell:listen' | 'doorbell:ring';
  readonly door: string;
  readonly nowMs: number;
}): Promise<Response | null> {
  const { c, limits, scope, door, nowMs } = input;
  const clientKey = requestClientKey(c);
  const allowed =
    limits.global.allow('global', nowMs) &&
    limits.ip.allow(clientKey, nowMs) &&
    limits.door.allow(door, nowMs) &&
    (await allowEdgeRateLimit(c.env?.DOORBELL_LIMITER, scope, clientKey));
  if (allowed) return null;
  c.header('retry-after', String(Math.ceil(RATE_WINDOW_MS / 1_000)));
  return c.json({ error: 'rate_limited' }, 429);
}

async function listenAtDoor(
  c: Context<ApiHonoEnv>,
  limits: DoorbellLimits,
  now: () => number
): Promise<Response> {
  const door = askedDoor(c.req.url);
  if (door === null) return c.json({ error: 'unknown_door' }, 400);
  if (c.req.header('upgrade')?.toLowerCase() !== 'websocket')
    return c.json({ error: 'upgrade_required' }, 426);
  const limited = await checkRateLimit({
    c,
    limits,
    scope: 'doorbell:listen',
    door,
    nowMs: now(),
  });
  if (limited !== null) return limited;
  const hub = c.env?.PUBSUB_HUB;
  if (hub === undefined) return c.json({ error: 'unavailable' }, 503);
  const topic = doorbellTopic(door);
  return hub
    .get(hub.idFromName(doorbellHubName(topic)), { locationHint: 'enam' })
    .fetch(hubUpgradeRequest(c.req.raw, [topic], null, { listenOnly: true }));
}

export function createDoorbellApp(
  pubsub: PubSub | null,
  options: { readonly now: () => number }
) {
  const now = options.now;
  const listenLimits = createDoorbellLimits(
    LISTEN_IP_LIMIT,
    LISTEN_DOOR_LIMIT,
    LISTEN_GLOBAL_LIMIT
  );
  const ringLimits = createDoorbellLimits(
    RING_IP_LIMIT,
    RING_DOOR_LIMIT,
    RING_GLOBAL_LIMIT
  );
  return new Hono<ApiHonoEnv>()
    .get(ROUTE, (c) => listenAtDoor(c, listenLimits, now))
    .post(ROUTE, async (c) => {
      const door = askedDoor(c.req.url);
      if (door === null) return c.json({ error: 'unknown_door' }, 400);
      const limited = await checkRateLimit({
        c,
        limits: ringLimits,
        scope: 'doorbell:ring',
        door,
        nowMs: now(),
      });
      if (limited !== null) return limited;
      if (pubsub === null) return c.json({ error: 'unavailable' }, 503);
      try {
        await pubsub.publish(doorbellTopic(door), { rung: true });
      } catch {
        return c.json({ error: 'unavailable' }, 503);
      }
      return c.body(null, 204);
    });
}
