import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import styles from './progression.module.css';
import listStyles from './progression-lists.module.css';

export type PreviewKind = 'strip' | 'grid-sm' | 'grid-lg';

export function StarGlyph(props: {
  earned: boolean;
  styleClass: string;
}): JSX.Element {
  return (
    <svg
      class={props.styleClass}
      data-earned={props.earned ? 'true' : 'false'}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        d="M12 2.4 15 8.5l6.7 1-4.8 4.7 1.1 6.7L12 17.7l-6 3.2 1.1-6.7-4.8-4.7 6.7-1Z"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linejoin="round"
      />
    </svg>
  );
}

export function TileStars(props: { count: 1 | 2 | 3 }): JSX.Element {
  return (
    <span class={styles['tileStars']} aria-hidden="true">
      <For each={[1, 2, 3]}>
        {(index) => (
          <StarGlyph
            earned={index <= props.count}
            styleClass={styles['tileStar'] ?? ''}
          />
        )}
      </For>
    </span>
  );
}

export function ProgressScaleBar(props: {
  fraction: number;
  complete?: boolean;
}): JSX.Element {
  const clamped = () => Math.min(1, Math.max(0, props.fraction));
  return (
    <span class={styles['barTrack']}>
      <span
        class={styles['barFill']}
        data-tone={props.complete ? 'complete' : 'active'}
        style={{ transform: `scaleX(${clamped()})` }}
      />
    </span>
  );
}

export function SegmentBar(props: {
  label: string;
  states: readonly ('done' | 'current' | 'open')[];
  doneCount: number;
}): JSX.Element {
  return (
    <div
      class={styles['segmentTrack']}
      role="progressbar"
      aria-label={props.label}
      aria-valuemin={0}
      aria-valuemax={props.states.length}
      aria-valuenow={props.doneCount}
    >
      <For each={props.states}>
        {(state) => <span class={styles['segment']} data-state={state} />}
      </For>
    </div>
  );
}

const PREVIEW_CELLS: Readonly<
  Record<PreviewKind, readonly [number, number][]>
> = {
  strip: [
    [16, 19],
    [25, 19],
  ],
  'grid-sm': [
    [19, 13],
    [29, 13],
    [9, 24],
    [29, 24],
  ],
  'grid-lg': [
    [19, 9],
    [29, 9],
    [9, 19],
    [19, 19],
    [29, 19],
    [9, 29],
    [29, 29],
  ],
};

export function MiniBoardPreview(props: { kind: PreviewKind }): JSX.Element {
  const frame = () =>
    props.kind === 'strip'
      ? { x: 4, y: 16, w: 36, h: 12, start: [7, 19], goal: [35, 22] }
      : props.kind === 'grid-sm'
        ? { x: 6, y: 10, w: 32, h: 24, start: [9, 13], goal: [22, 27] }
        : { x: 6, y: 6, w: 32, h: 32, start: [9, 9], goal: [22, 32] };
  return (
    <span class={listStyles['packPreview']} aria-hidden="true">
      <svg class={listStyles['miniBoard']} viewBox="0 0 44 44" fill="none">
        <rect
          x={frame().x}
          y={frame().y}
          width={frame().w}
          height={frame().h}
          rx="3"
          fill="var(--ui-color-surface1)"
        />
        <For each={PREVIEW_CELLS[props.kind]}>
          {([x, y]) => (
            <rect
              x={x}
              y={y}
              width="6"
              height="6"
              rx="1.5"
              fill="var(--ui-color-surface3)"
            />
          )}
        </For>
        <rect
          x={frame().start[0]}
          y={frame().start[1]}
          width="6"
          height="6"
          rx="3"
          fill="var(--ui-color-amber)"
        />
        <circle
          cx={frame().goal[0]}
          cy={frame().goal[1]}
          r="3"
          stroke="var(--ui-color-mint)"
          stroke-width="2"
        />
      </svg>
    </span>
  );
}
