import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  type MoveVerdict,
  sideReview,
} from '@pkgs/turn-game-shared-ts/game-companion';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Progress } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';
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

/** Explain the reviewed moves at the requested level of detail. */
export function MoveAnalysis(
  props: ReviewProps & { readonly purpose: 'summary' | 'report' }
): JSX.Element {
  const { t } = useLingui();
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
      />
      <ReviewReport sides={sides()} grades={plan().grades} />
      <Show when={props.purpose === 'report'}>
        <Narrative purpose="metadata">
          <Trans>
            Accuracy estimates how closely moves match recommendations.
          </Trans>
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
