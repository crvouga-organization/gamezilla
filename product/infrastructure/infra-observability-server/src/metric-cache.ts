import type { MetricSource } from '@platform/observability-archive-shared/metric-archive';
import type { TimeWindow } from '@platform/observability-archive-shared/metric-selector';
import type { MetricPoint } from '@platform/observability-archive-shared/otlp-metric-points';

type Loaded = {
  readonly window: TimeWindow;
  readonly points: Promise<readonly MetricPoint[]>;
};

function covers(outer: TimeWindow, inner: TimeWindow): boolean {
  return outer.fromMs <= inner.fromMs && outer.toMs >= inner.toMs;
}

export function cachedMetricSource(source: MetricSource): MetricSource {
  const loaded = new Map<string, Loaded>();
  const load = (name: string, window: TimeWindow) => {
    const found = loaded.get(name);
    if (found !== undefined && covers(found.window, window)) return found;
    const wanted =
      found === undefined
        ? window
        : {
            fromMs: Math.min(found.window.fromMs, window.fromMs),
            toMs: Math.max(found.window.toMs, window.toMs),
          };
    const next: Loaded = {
      window: wanted,
      points: source.points(wanted, [name]),
    };
    loaded.set(name, next);
    next.points.catch(() => {
      if (loaded.get(name) === next) loaded.delete(name);
    });
    return next;
  };
  return {
    async points(window, names) {
      const answers = await Promise.all(
        [...new Set(names)].map((name) => load(name, window).points)
      );
      return answers.flat();
    },
  };
}
