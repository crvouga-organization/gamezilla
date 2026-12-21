import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { createMemo, For } from 'solid-js';
import { METRIC_MAX_ACROSS, type MetricRows, metricRows } from './metric-rows';
import styles from './metric-strip.module.css';

export type SummaryMetric = {
  readonly label: JSX.Element;
  readonly value: JSX.Element;
  readonly detail?: JSX.Element;
  readonly testId?: string | undefined;
  readonly valueTestId?: string | undefined;
};
export type MetricStripProps = {
  readonly metrics: readonly SummaryMetric[];
  readonly 'aria-label': string;
  readonly dataSet?: ComponentDataSet;
  /** `md` fits two tiles across a phone, for longer captions; default `sm`. */
  readonly tileMinWidth?: 'sm' | 'md' | undefined;
};

const ACROSS = Array.from({ length: METRIC_MAX_ACROSS }, (_, i) => i + 1);

function layoutStyle(
  plans: readonly MetricRows[],
  pick: (plan: MetricRows) => number,
  name: 'units' | 'span'
): JSX.CSSProperties {
  return Object.fromEntries(
    plans.map((plan, i) => [`--${name}-${i + 1}`, String(pick(plan))])
  );
}

/**
 * A row of stat tiles, wrapping when they no longer fit: a caption, the
 * number in the `stat` role, and an optional footnote. Rows are balanced
 * and the last one stretches across the strip, so an odd count never
 * leaves an empty cell (five tiles on a phone are three and two). Values
 * retain their units and never imply a verdict; a count that can pass
 * 1,000 is passed compact (`formatCompactNumber`).
 */
export function MetricStrip(props: MetricStripProps): JSX.Element {
  const plans = createMemo(() =>
    ACROSS.map((across) => metricRows(props.metrics.length, across))
  );
  return (
    <div class={styles['strip']} data-tile={props.tileMinWidth ?? 'sm'}>
      <dl
        aria-label={props['aria-label']}
        class={`grid m-0 gap-2 ${styles['grid']}`}
        style={layoutStyle(plans(), (plan) => plan.units, 'units')}
        {...dataAttrs({ component: 'MetricStrip', ...props.dataSet })}
      >
        <For each={props.metrics}>
          {(metric, index) => (
            <MetricTile
              metric={metric}
              style={layoutStyle(plans(), (plan) => plan.span(index()), 'span')}
            />
          )}
        </For>
      </dl>
    </div>
  );
}

function MetricTile(props: {
  metric: SummaryMetric;
  style: JSX.CSSProperties;
}): JSX.Element {
  const metric = () => props.metric;
  return (
    <div
      class={`grid grid-rows-subgrid row-span-3 gap-1 min-w-0 rounded-card bg-surface px-3 py-3 ${styles['tile']}`}
      style={props.style}
      data-testid={metric().testId}
    >
      <dt class="text textCaption line-clamp-2">{metric().label}</dt>
      <dd class="text textStat m-0" data-testid={metric().valueTestId}>
        {metric().value}
      </dd>
      <dd class="text textCaption m-0">{metric().detail}</dd>
    </div>
  );
}
