import { assert } from '@platform/assert-shared/singleton';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type {
  MoveGrade,
  MoveVerdict,
} from '@platform/turn-game-shared/game-companion';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import { useMoveGradeLabel } from '@product/game-ui-client/move-strip';
import type { JSX } from '@solidjs/web';
import { createMemo, For } from 'solid-js';
import styles from './evaluation-graph.module.css';

const MARKED: ReadonlySet<MoveGrade> = new Set<MoveGrade>([
  'brilliant',
  'great',
  'mistake',
  'miss',
  'blunder',
]);

type Point = { readonly x: number; readonly y: number };

function pointsOf(
  verdicts: readonly MoveVerdict[],
  total: number
): readonly Point[] {
  const last = Math.max(1, total);
  return [
    { x: 0, y: 50 },
    ...verdicts.map((verdict) => {
      assert.positive(
        last,
        'evaluation graph move denominator must be positive'
      );
      return {
        x: (verdict.ply / last) * 100,
        y: 100 - verdict.firstSeatShare * 100,
      };
    }),
  ];
}

function areaOf(points: readonly Point[]): string {
  const end = points.at(-1)?.x ?? 0;
  const line = points
    .map((point) => `L${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join('');
  return `M0 100${line}L${end.toFixed(2)} 100Z`;
}

function percent(value: number): string {
  return `${value.toFixed(2)}%`;
}

type EvaluationGraphProps = {
  readonly verdicts: readonly MoveVerdict[];
  /** The moves in the game; the graph is this wide from the start. */
  readonly total: number;
  readonly ply: number;
  readonly onSeek: (ply: number) => void;
  /** `sm` is one thin strip under the companion. Defaults to `md`. */
  readonly size?: 'sm' | 'md' | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
};

function SeekSlider(props: EvaluationGraphProps): JSX.Element {
  const { t } = useLingui();
  const gradeLabel = useMoveGradeLabel();
  function valueText(): string {
    const { ply, total } = props;
    if (ply === 0) return t`Starting position`;
    const verdict = props.verdicts.find((move) => move.ply === ply);
    if (!verdict) return t`Move ${ply} of ${total}, review pending`;
    return t`Move ${ply} of ${total}, ${verdict.label}, ${gradeLabel(verdict.grade)}`;
  }

  return (
    <input
      type="range"
      class={styles['seek']}
      min={0}
      max={props.total}
      step={1}
      value={props.ply}
      aria-label={t`Move through the game`}
      aria-valuetext={valueText()}
      onInput={(event) => props.onSeek(event.currentTarget.valueAsNumber)}
      data-testid="evaluation-graph-seek"
    />
  );
}

/**
 * Shows how the evaluation changed over reviewed moves. Dragging or
 * arrow keys move the board through the whole game, including pending moves.
 */
export function EvaluationGraph(props: EvaluationGraphProps): JSX.Element {
  const { t } = useLingui();
  const points = createMemo(() => pointsOf(props.verdicts, props.total));
  const marks = createMemo(() =>
    props.verdicts.filter((verdict) => MARKED.has(verdict.grade))
  );
  const left = (ply: number): string =>
    percent((ply / Math.max(1, props.total)) * 100);
  return (
    <label class="box gap-1 text textLabel">
      {t`Move through the game`}
      <span
        class={styles['graph']}
        data-size={props.size ?? 'md'}
        {...dataAttrs({ component: 'EvaluationGraph', ...props.dataSet })}
      >
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <rect width={points().at(-1)?.x ?? 0} height="100" />
          <path d={areaOf(points())} />
          <line x1="0" x2="100" y1="50" y2="50" />
        </svg>
        <span
          class={styles['cursor']}
          style={{ left: left(props.ply) }}
          aria-hidden="true"
        />
        <For each={marks()}>
          {(verdict) => (
            <span
              class={styles['dot']}
              data-grade={verdict.grade}
              style={{
                left: left(verdict.ply),
                top: percent(100 - verdict.firstSeatShare * 100),
              }}
              aria-hidden="true"
            />
          )}
        </For>
        <SeekSlider {...props} />
      </span>
    </label>
  );
}
