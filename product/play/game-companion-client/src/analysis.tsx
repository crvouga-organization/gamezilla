import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  type MoveGrade,
  type MoveVerdict,
  sideReview,
} from '@platform/turn-game-shared/game-companion';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Progress } from '@platform/ui-semantic-client/semantic-session';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { assessmentPlan } from './companion-policy';
import { EvaluationGraph } from './evaluation-graph/index';
import { ReviewReport } from './review-report/index';

type ReviewProps = {
  readonly ply: number;
  readonly onSeek: (ply: number) => void;
  readonly review: {
    readonly verdicts: readonly MoveVerdict[];
    readonly total: number;
    readonly sides: readonly {
      readonly side: GameSide;
      readonly name: string;
    }[];
  };
};

type AnalysisProps = ReviewProps & {
  readonly purpose: 'summary' | 'report';
  readonly jumpEnabled?: boolean;
  readonly afterJump?: () => void;
};

function gradeNavigation(props: AnalysisProps) {
  return (side: GameSide, grade: MoveGrade) => {
    const matching = props.review.verdicts.filter(
      (v) => v.side === side && v.grade === grade
    );
    const next = matching.find((v) => v.ply > props.ply) ?? matching[0];
    if (!next) return;
    props.onSeek(next.ply);
    props.afterJump?.();
  };
}

/** Explain the reviewed moves at the requested level of detail. */
export function MoveAnalysis(props: AnalysisProps): JSX.Element {
  const { t } = useLingui();
  const jump = gradeNavigation(props);
  const plan = createMemo(() =>
    assessmentPlan(
      props.purpose,
      props.review.verdicts.length,
      props.review.total
    )
  );
  const sides = createMemo(() =>
    props.review.sides.map(({ side, name }) => ({
      ...sideReview(props.review.verdicts, side),
      name,
    }))
  );
  return (
    <Section purpose="workflow">
      <EvaluationGraph
        verdicts={props.review.verdicts}
        total={props.review.total}
        ply={props.ply}
        onSeek={props.onSeek}
        reportSides={
          props.purpose === 'report' ? props.review.sides : undefined
        }
      />
      <ReviewReport
        sides={sides()}
        grades={plan().grades}
        jump={props.jumpEnabled ? jump : undefined}
      />
      <Show when={props.purpose === 'report'}>
        <Narrative purpose="metadata">
          <Trans>
            Accuracy estimates how closely moves match recommendations.
          </Trans>
          <Show when={props.jumpEnabled && props.review.verdicts.length}>
            {' '}
            <Trans>Select a count to jump to the next matching move.</Trans>
          </Show>
          <Show when={sides().some((side) => side.accuracy === null)}>
            {' '}
            <Trans>A dash means no moves reviewed.</Trans>
          </Show>
        </Narrative>
      </Show>
      <Show when={plan().fraction < 1}>
        <Supplement purpose="description">
          <Progress
            scope="task"
            name={t`Reviewing the game`}
            fraction={plan().fraction}
          />
        </Supplement>
      </Show>
    </Section>
  );
}
