import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { Progress } from '@ui-sdk/solid/progress';
import { For, Show } from 'solid-js';
import { spaced } from '../layout-classes';
import styles from './progress-bar.module.css';

export type ProgressBarTone = 'tint' | 'success' | 'destructive';

export type ProgressBarSize = 'sm' | 'md';

export type ProgressSegmentState = 'done' | 'current' | 'open';

const MAX_SEGMENTS = 40;

export function condenseSegments(
  segments: readonly ProgressSegmentState[]
): readonly ProgressSegmentState[] {
  if (segments.length <= MAX_SEGMENTS) return segments;
  return Array.from({ length: MAX_SEGMENTS }, (_, bucket) => {
    const from = Math.floor((bucket * segments.length) / MAX_SEGMENTS);
    const to = Math.floor(((bucket + 1) * segments.length) / MAX_SEGMENTS);
    const slice = segments.slice(from, to);
    if (slice.every((state) => state === 'done')) return 'done' as const;
    if (slice.some((state) => state === 'current' || state === 'done'))
      return 'current' as const;
    return 'open' as const;
  });
}

export type ProgressBarProps = {
  /** Fraction completed, 0..1. */
  progress: number;
  /** Accessible name; when set it is shown with the percentage. */
  label?: string | undefined;
  /**
   * Accessible name for a bare track whose words sit beside it (`7 of 12
   * rated games`): names the bar without drawing a label.
   */
  accessibleLabel?: string | undefined;
  /** Supporting copy under a labelled bar. */
  description?: JSX.Element | undefined;
  /** Default `tint`. */
  tone?: ProgressBarTone | undefined;
  /** Default `md`. */
  size?: ProgressBarSize | undefined;
  /** Distinct step states drawn as a segmented track; long sequences are condensed. */
  segments?: readonly ProgressSegmentState[] | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

const TONE: Readonly<Record<ProgressBarTone, string>> = {
  tint: 'bg-tint',
  success: 'bg-success',
  destructive: 'bg-destructive',
};

const SIZE: Readonly<Record<ProgressBarSize, string>> = {
  sm: 'h-1',
  md: 'h-2',
};

function clamp01(v: number): number {
  return Number.isNaN(v) ? 0 : Math.min(Math.max(v, 0), 1);
}

function SegmentedProgressTrack(props: {
  value: number;
  label: string | undefined;
  segments: readonly ProgressSegmentState[];
}): JSX.Element {
  return (
    <Progress
      class={styles['segments']}
      value={props.value}
      min={0}
      max={1}
      aria-label={props.label}
    >
      <For each={props.segments}>
        {(state) => (
          <span
            aria-hidden="true"
            class={styles['segment']}
            data-state={state}
          />
        )}
      </For>
    </Progress>
  );
}

function ProgressTrack(props: {
  value: number;
  label: string | undefined;
  tone: ProgressBarTone;
  size: ProgressBarSize;
}): JSX.Element {
  return (
    <Progress
      class={`box wellTrack w-full overflow-hidden rounded-full bg-border ${SIZE[props.size]}`}
      value={props.value}
      min={0}
      max={1}
      aria-label={props.label}
    >
      <span
        aria-hidden="true"
        class={spaced([
          'box h-full rounded-full',
          TONE[props.tone],
          styles['fill'],
        ])}
        style={{
          transform: `scaleX(${Math.min(1, Math.max(0, props.value))})`,
        }}
      />
    </Progress>
  );
}

/**
 * `ProgressBar` -- the one progress indicator: a fraction from zero to one of
 * work whose total is known. A wait of unknown length is never a bar; it is
 * the `Spinner` (`LoadingState`, or a bare `Spinner` beside one value).
 *
 * With a `label` the bar is named, shows the percentage beside the label and
 * an optional `description` below it. Without one it is the bare track.
 * Exposes `role="progressbar"` with `aria-valuenow`. Announce completion
 * only after the operation succeeds.
 *
 * @example
 * ```tsx
 * <ProgressBar label={t`Uploading file`} progress={0.6} />
 * <ProgressBar progress={0.3} size="sm" />
 * ```
 */
export function ProgressBar(props: ProgressBarProps): JSX.Element {
  const { t } = useLingui();
  const value = (): number => clamp01(props.progress);
  const segments = (): readonly ProgressSegmentState[] | undefined =>
    props.segments !== undefined && props.segments.length > 0
      ? condenseSegments(props.segments)
      : undefined;
  const accessibleName = () =>
    props.label ?? props.accessibleLabel ?? t`Progress`;
  return (
    <div
      class="box w-full min-w-0 gap-2"
      {...dataAttrs({ component: 'ProgressBar', ...props.dataSet })}
    >
      <Show when={props.label}>
        {(label) => (
          <div class="box flex-row items-baseline justify-between gap-3">
            <span class="text textLabel">{label()}</span>
            <span class="text textCaption textNumeral">
              {Math.floor(value() * 100)}%
            </span>
          </div>
        )}
      </Show>
      <Show
        when={segments()}
        fallback={
          <ProgressTrack
            value={value()}
            label={accessibleName()}
            tone={props.tone ?? 'tint'}
            size={props.size ?? 'md'}
          />
        }
      >
        {(list) => (
          <SegmentedProgressTrack
            value={value()}
            label={accessibleName()}
            segments={list()}
          />
        )}
      </Show>
      <Show when={props.label !== undefined && props.description}>
        <div class="text textCaption">{props.description}</div>
      </Show>
    </div>
  );
}
