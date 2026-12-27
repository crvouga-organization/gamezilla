import type { Clock, Timers } from '@platform/clock-shared/types';
import {
  createFaultSlot,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import { chosen } from '@product/game-scenarios-harness/draws';

export const LATENCIES_MS = [5, 20, 40, 80, 150, 250, 400] as const;
type Delay = { readonly latencyMs: number; readonly jitterMs: number };

export type OrderedLine = {
  readonly latencyMs: number;
  readonly travel: (index: number, latency: number, jitterMs: number) => void;
  readonly calm: () => void;
  readonly carry: (way: 'up' | 'down', arrive: () => void) => void;
};

type LineHost = {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly faults: FaultRecorder;
};

export function orderedLine(
  { clock, timers, faults }: LineHost,
  random: () => number,
  seat: number
): OrderedLine {
  const last = { up: 0, down: 0 };
  const travel = createFaultSlot<Delay>(faults);
  let delay: Delay = { latencyMs: 40, jitterMs: 5 };
  let original = delay;
  return {
    get latencyMs() {
      return delay.latencyMs;
    },
    travel(index, latency, jitterMs) {
      const latencyMs = chosen(LATENCIES_MS, latency);
      if (delay.latencyMs === latencyMs && delay.jitterMs === jitterMs) return;
      travel.expect(travel.pending() ?? delay, {
        action: 'travel',
        args: [index, latency, jitterMs],
      });
      delay = { latencyMs, jitterMs };
    },
    calm() {
      travel.calm();
      delay = { latencyMs: 20, jitterMs: 0 };
    },
    carry(way, arrive) {
      const now = clock.now();
      const sample = random();
      const due = ({ latencyMs, jitterMs }: Delay) =>
        Math.max(last[way], now + (latencyMs + sample * jitterMs));
      const at = due(delay);
      const previous = travel.pending();
      if (faults.count(String(seat)) === 1) original = previous ?? delay;
      if (previous !== null && at !== due(previous)) travel.take()?.fire();
      if (faults.active()) {
        for (const latency of [0, LATENCIES_MS.length - 1]) {
          const latencyMs = chosen(LATENCIES_MS, latency);
          const alternative = due({ latencyMs, jitterMs: 0 });
          if (at !== alternative && due(original) !== alternative)
            faults.visit('travel', [seat, latency, 0], false);
        }
      }
      last[way] = at;
      timers.setTimeout(arrive, at - now);
    },
  };
}
