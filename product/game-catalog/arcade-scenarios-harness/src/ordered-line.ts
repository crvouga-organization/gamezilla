import type { Clock, Timers } from '@platform/clock-shared/types';

export type OrderedLine = {
  latencyMs: number;
  jitterMs: number;
  readonly carry: (way: 'up' | 'down', arrive: () => void) => void;
};

export function orderedLine(
  { clock, timers }: { readonly clock: Clock; readonly timers: Timers },
  random: () => number
): OrderedLine {
  const last = { up: 0, down: 0 };
  const line: OrderedLine = {
    latencyMs: 40,
    jitterMs: 5,
    carry: (way, arrive) => {
      const now = clock.now();
      const travels = line.latencyMs + random() * line.jitterMs;
      last[way] = Math.max(last[way], now + travels);
      timers.setTimeout(arrive, last[way] - now);
    },
  };
  return line;
}
