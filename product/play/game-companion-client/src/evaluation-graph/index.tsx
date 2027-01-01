import { assert } from '@platform/assert-shared/singleton';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type {
  MoveGrade,
  MoveVerdict,
} from '@platform/turn-game-shared/game-companion';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import { useMoveGradeLabel } from '@product/game-ui-client/move-strip';
import type { JSX } from '@solidjs/web';
import { createMemo, createUniqueId, For, Show } from 'solid-js';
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
  readonly reportSides?:
    | readonly { side: GameSide; name: string }[]
    | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
};

function useGraphReading(props: EvaluationGraphProps) {
  const { t } = useLingui();
  const gradeLabel = useMoveGradeLabel();
  const current = createMemo(() =>
    props.verdicts.find((v) => v.ply === props.ply)
  );
  const direction = createMemo(() => {
    const sides = props.reportSides;
    if (!sides || sides.length < 2 || !props.verdicts.length) return undefined;
    const first = sides.find((side) => side.side === 'white')?.name;
    const others =
      sides.length === 2
        ? sides.find((side) => side.side === 'black')?.name
        : t`the other players`;
    if (!first || !others || first === others) return undefined;
    return t`Higher favors ${first}. Lower favors ${others}.`;
  });
  const title = () =>
    props.ply === 0
      ? t`Starting position`
      : t`Move ${props.ply} of ${props.total}`;
  const description = () => {
    const move = current();
    if (!move)
      return props.ply === 0 ? t`Move through the game` : t`Review pending`;
    const player = props.reportSides?.find(
      (seat) => seat.side === move.side
    )?.name;
    return [player, move.label, gradeLabel(move.grade)]
      .filter(Boolean)
      .join(' · ');
  };
  const spoken = () => {
    const { ply, total } = props;
    if (ply === 0) return t`Starting position`;
    const verdict = current();
    if (!verdict) return t`Move ${ply} of ${total}, review pending`;
    const position = t`Move ${ply} of ${total}, ${verdict.label}, ${gradeLabel(verdict.grade)}`;
    return props.reportSides && verdict.score
      ? t`${position}, ${verdict.score}`
      : position;
  };
  return {
    current,
    title,
    direction,
    description,
    spoken,
    legend: createUniqueId(),
    control: createUniqueId(),
  };
}

type Reading = ReturnType<typeof useGraphReading>;

function GraphTitle(props: { read: Reading }) {
  return (
    <span class={styles['title']}>
      <span>{props.read.title()}</span>
      <Show when={props.read.current()?.score}>
        {(score) => <span>{score()}</span>}
      </Show>
    </span>
  );
}

function GraphDescription(props: { read: Reading }) {
  return (
    <span class={styles['caption']}>
      <span>{props.read.description()}</span>
      <Show when={props.read.direction()}>
        {(guide) => <span id={props.read.legend}>{guide()}</span>}
      </Show>
    </span>
  );
}

function GraphArea(props: { points: readonly Point[] }) {
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <rect width={props.points.at(-1)?.x ?? 0} height="100" />
      <path d={areaOf(props.points)} />
      <line x1="0" x2="100" y1="50" y2="50" />
    </svg>
  );
}

function GraphMarks(props: {
  marks: readonly MoveVerdict[];
  left: (ply: number) => string;
}) {
  return (
    <For each={props.marks}>
      {(verdict) => (
        <span
          class={styles['dot']}
          data-grade={verdict.grade}
          style={{
            left: props.left(verdict.ply),
            top: percent(100 - verdict.firstSeatShare * 100),
          }}
          aria-hidden="true"
        />
      )}
    </For>
  );
}

/**
 * Shows how the evaluation changed over reviewed moves. Dragging or
 * arrow keys move the board through the whole game, including pending moves.
 */
export function EvaluationGraph(props: EvaluationGraphProps): JSX.Element {
  const { t } = useLingui();
  const read = useGraphReading(props);
  const points = createMemo(() => pointsOf(props.verdicts, props.total));
  const marks = createMemo(() =>
    props.verdicts.filter((verdict) => MARKED.has(verdict.grade))
  );
  const left = (ply: number): string =>
    percent((ply / Math.max(1, props.total)) * 100);
  return (
    <label class="box gap-1 text textLabel" for={read.control}>
      <Show
        when={props.reportSides}
        fallback={<Trans>Move through the game</Trans>}
      >
        <GraphTitle read={read} />
      </Show>
      <span
        class={styles['graph']}
        data-size={props.size ?? 'md'}
        {...dataAttrs({ component: 'EvaluationGraph', ...props.dataSet })}
      >
        <GraphArea points={points()} />
        <span
          class={styles['cursor']}
          style={{ left: left(props.ply) }}
          aria-hidden="true"
        />
        <GraphMarks marks={marks()} left={left} />
        <input
          id={read.control}
          type="range"
          class={styles['seek']}
          min={0}
          max={props.total}
          step={1}
          value={props.ply}
          aria-label={t`Move through the game`}
          aria-valuetext={read.spoken()}
          aria-describedby={read.direction() ? read.legend : undefined}
          onInput={(event) => props.onSeek(event.currentTarget.valueAsNumber)}
          data-testid="evaluation-graph-seek"
        />
      </span>
      <Show when={props.reportSides}>
        <GraphDescription read={read} />
      </Show>
    </label>
  );
}
