import type { Clock } from '@platform/clock-shared/types';
import { type ActorHost, type ActorPort, envelope } from './actor-protocol';

const MAX_NAMES = 64;

function counters() {
  return {
    starts: 0,
    failures: 0,
    cancelled: 0,
    completed: 0,
    deliveries: 0,
    overBudget: 0,
    longestDeliveryMs: 0,
    dropped: 0,
    peakDepth: 0,
    lastExecutionMs: 0,
    lastRoundTripMs: 0,
    inflight: new Set<number[]>(),
  };
}

type Counters = ReturnType<typeof counters>;

function snapshot(stats: Counters, now: number) {
  const { inflight, ...values } = stats;
  let depth = 0;
  let oldest = now;
  for (const times of inflight) {
    depth += times.length;
    oldest = Math.min(oldest, times[0] ?? now);
  }
  return {
    ...values,
    depth,
    oldestMs: Math.max(0, now - oldest),
    withinDeliveryTarget:
      values.deliveries === 0
        ? null
        : values.overBudget * 20 <= values.deliveries,
  };
}

function execution(stats: Counters, value: unknown) {
  if (
    value &&
    typeof value === 'object' &&
    'executionMs' in value &&
    typeof value.executionMs === 'number' &&
    Number.isFinite(value.executionMs)
  )
    stats.lastExecutionMs = Math.max(0, value.executionMs);
}

function delivery(stats: Counters, cost: number) {
  stats.deliveries++;
  if (cost >= 1) stats.overBudget++;
  stats.longestDeliveryMs = Math.max(stats.longestDeliveryMs, cost);
}

function observe(port: ActorPort, stats: Counters, clock: Clock): ActorPort {
  const times: number[] = [];
  stats.starts++;
  stats.inflight.add(times);
  return {
    post(value, transfer) {
      port.post(value, transfer);
      const msg = envelope(value);
      if (msg?.kind === 'cancel') stats.cancelled++;
      if (msg?.kind !== 'ask') return;
      times.push(clock.now());
      stats.peakDepth = Math.max(stats.peakDepth, times.length);
    },
    listen(receive, fail) {
      port.listen(
        (value) => {
          const msg = envelope(value);
          if (msg?.kind === 'failure' || msg?.kind === 'result') {
            const start = times.shift();
            if (start !== undefined)
              stats.lastRoundTripMs = Math.max(0, clock.now() - start);
            if (msg.kind === 'failure') stats.failures++;
            else stats.completed++;
            execution(stats, value);
          }
          if (msg?.kind === 'ready') return receive(value);
          const start = clock.now();
          receive(value);
          const cost = Math.max(0, clock.now() - start);
          delivery(stats, cost);
        },
        (error) => {
          stats.failures++;
          fail(error);
        }
      );
    },
    close() {
      if (stats.inflight.delete(times)) stats.dropped += times.length;
      port.close();
    },
  };
}

export function inspectableHost(host: ActorHost, clock: Clock) {
  const entries = new Map<string, Counters>();
  const open: ActorHost = (name) => {
    const port = host(name);
    if (!port) return null;
    const previous = entries.get(name);
    if (!previous && entries.size >= MAX_NAMES) return port;
    const stats = previous ?? counters();
    entries.set(name, stats);
    return observe(port, stats, clock);
  };
  function inspect() {
    const now = clock.now();
    return Array.from(entries, ([name, stats]) => ({
      name,
      ...snapshot(stats, now),
    }));
  }
  return { open, inspect };
}
