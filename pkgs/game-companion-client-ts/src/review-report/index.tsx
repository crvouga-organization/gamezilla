import {
  MoveGradeMark,
  useMoveGradeLabel,
} from '@pkgs/game-ui-client-ts/move-strip';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  MOVE_GRADES,
  type MoveGrade,
  type SideReview,
} from '@pkgs/turn-game-shared-ts/game-companion';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { Pressable } from '@pkgs/ui-root-client-ts/pressable';
import { P } from '@pkgs/ui-root-client-ts/text';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import styles from './review-report.module.css';

export type ReviewReportSide = SideReview & {
  readonly name: string;
  readonly mark?: JSX.Element | undefined;
};

type GradeJump = (side: GameSide, grade: MoveGrade) => void;

function shown(
  sides: readonly ReviewReportSide[],
  grades: 'key' | 'all'
): readonly MoveGrade[] {
  const always: ReadonlySet<MoveGrade> = new Set<MoveGrade>([
    'brilliant',
    'great',
    'best',
    'mistake',
    'miss',
    'blunder',
  ]);
  return MOVE_GRADES.filter((grade) =>
    grades === 'key'
      ? always.has(grade)
      : sides.some((side) => side.grades[grade] > 0)
  );
}

function AnalysisRows(props: { sides: readonly ReviewReportSide[] }) {
  const { t } = useLingui();
  const metrics = () =>
    [
      { label: t`Opening`, key: 'opening' },
      { label: t`Middlegame`, key: 'middlegame' },
      { label: t`Endgame`, key: 'endgame' },
      { label: t`Avg. pawns lost per move`, key: 'loss' },
    ] as const;
  return (
    <For each={metrics()}>
      {(row) => {
        const value = (side: ReviewReportSide) =>
          row.key === 'loss' ? side.averageLoss : side.phaseAccuracy?.[row.key];
        const display = (side: ReviewReportSide) => {
          const score = value(side);
          if (score === undefined) return '—';
          return row.key === 'loss'
            ? (score / 100).toFixed(2)
            : score.toFixed(1) + '%';
        };
        return (
          <Show when={props.sides.some((side) => value(side) !== undefined)}>
            <tr>
              <th scope="row">
                <P variant="caption" tone="secondary">
                  {row.label}
                </P>
              </th>
              <For each={props.sides}>
                {(side) => (
                  <td>
                    <P variant="label">{display(side)}</P>
                  </td>
                )}
              </For>
            </tr>
          </Show>
        );
      }}
    </For>
  );
}

function ReportHead(props: {
  readonly sides: readonly ReviewReportSide[];
}): JSX.Element {
  return (
    <thead>
      <tr>
        <td />
        <For each={props.sides}>
          {(side) => (
            <th scope="col">
              <span class={styles['name']}>
                {side.mark}
                <P variant="label">{side.name}</P>
              </span>
            </th>
          )}
        </For>
      </tr>
      <tr>
        <th scope="row">
          <P variant="caption" tone="secondary">
            <Trans>Estimated accuracy</Trans>
          </P>
        </th>
        <For each={props.sides}>
          {(side) => (
            <td>
              <P
                variant="stat"
                dataSet={{ testid: `review-accuracy-${side.side}` }}
              >
                {side.accuracy === null ? '—' : side.accuracy.toFixed(1) + '%'}
              </P>
            </td>
          )}
        </For>
      </tr>
    </thead>
  );
}

function GradeCount(props: {
  readonly side: ReviewReportSide;
  readonly grade: MoveGrade;
  readonly label: string;
  readonly jump: GradeJump | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const count = () => props.side.grades[props.grade];
  const number = () => (
    <span class={count() > 0 ? styles['count'] : styles['none']}>
      {count()}
    </span>
  );
  return (
    <Show when={props.jump && count() > 0} fallback={number()}>
      <Pressable
        width="full"
        minHeight="control"
        align="center"
        justify="center"
        shape="control"
        testId={`review-grade-${props.side.side}-${props.grade}`}
        aria-label={t`Go to the next move graded ${props.label} for ${props.side.name} (${count()} total)`}
        onPress={() => props.jump?.(props.side.side, props.grade)}
      >
        {number()}
      </Pressable>
    </Show>
  );
}

/**
 * How each side played a reviewed game: their accuracy, then how many of
 * their moves were brilliant, great, mistaken and so on.
 */
export function ReviewReport(props: {
  readonly sides: readonly ReviewReportSide[];
  /** `key` lists the grades worth talking about; `all`, every one played. */
  readonly grades?: 'key' | 'all' | undefined;
  /** Go to this player's next move with the selected grade. */
  readonly jump?: GradeJump | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const label = useMoveGradeLabel();
  const rows = createMemo(() => shown(props.sides, props.grades ?? 'key'));
  return (
    <table
      class={styles['report']}
      aria-label={t`How each side played`}
      data-component="ReviewReport"
    >
      <ReportHead sides={props.sides} />
      <tbody>
        <Show when={props.grades === 'all'}>
          <AnalysisRows sides={props.sides} />
        </Show>
        <For each={rows()}>
          {(grade) => (
            <tr>
              <th scope="row">
                <span class={styles['grade']}>
                  <MoveGradeMark grade={grade} />
                  <P variant="body">{label(grade)}</P>
                </span>
              </th>
              <For each={props.sides} keyed={(side) => side.side}>
                {(side) => (
                  <td>
                    <GradeCount
                      side={side()}
                      grade={grade}
                      label={label(grade)}
                      jump={props.jump}
                    />
                  </td>
                )}
              </For>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}
