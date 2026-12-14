import { plural, t } from '@lingui/core/macro';
import { MoveAnalysis } from '@pkgs/game-coach-client-ts/analysis';
import {
  type AssessedMove,
  Guidance,
} from '@pkgs/game-coach-client-ts/guidance';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  type CoachWords,
  isNotable,
  keyMoments,
  type MoveGrade,
  type MoveVerdict,
} from '@pkgs/turn-game-shared-ts/game-coach';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show, untrack } from 'solid-js';
import type { CoachReading } from './use-coach-reading';

export type CoachReviewSide = {
  readonly side: GameSide;
  readonly name: string;
  readonly you: boolean;
};

export type CoachReview = CoachReading & {
  readonly id: string;
  readonly sides: readonly CoachReviewSide[];
  readonly pointed: {
    readonly ply: number;
    readonly label: string;
    readonly reason: string;
  } | null;
  readonly onPoint: (verdict: MoveVerdict | null) => void;
};

type ReviewProps = {
  readonly review: CoachReview;
  readonly ply: number;
  readonly onSeek: (ply: number) => void;
};

export function reviewRead(review: CoachReading): boolean {
  return review.verdicts.length >= review.total;
}

export function notableGrade(
  verdict: MoveVerdict | undefined
): MoveGrade | undefined {
  return verdict !== undefined && isNotable(verdict.grade)
    ? verdict.grade
    : undefined;
}

function ownSide(review: CoachReview): CoachReviewSide | undefined {
  return review.sides.find((side) => side.you);
}

function momentsLine(review: CoachReview): string {
  const count = keyMoments(review.verdicts, ownSide(review)?.side).length;
  if (!reviewRead(review) || count === 0)
    return t`Step through it and I'll tell you what I see.`;
  return plural(count, {
    one: 'Step through it with me. Watch for # key moment.',
    other: 'Step through it with me. Watch for # key moments.',
  });
}

type Words = CoachWords & {
  readonly move: AssessedMove | null;
  readonly thinking: boolean;
};

const SAID: Pick<Words, 'move' | 'thinking'> = { move: null, thinking: false };

function wordsAt(review: CoachReview, ply: number): Words {
  if (review.pointed?.ply === ply) {
    const { label, reason } = review.pointed;
    const words = t`Here, ${label} was the better move.`;
    return { ...SAID, message: `${words} ${reason}`.trim(), mood: 'curious' };
  }
  if (ply === 0)
    return { ...SAID, message: momentsLine(review), mood: 'pleased' };
  const verdict = review.verdicts[ply - 1];
  return verdict === undefined
    ? { message: '', mood: 'thinking', move: null, thinking: true }
    : { ...verdict, move: verdict, thinking: false };
}

function CoachReviewLine(props: {
  readonly analysis: ReviewProps;
}): JSX.Element {
  const words = createMemo(() =>
    wordsAt(props.analysis.review, props.analysis.ply)
  );
  return (
    <Guidance
      purpose="analysis"
      message={words().message}
      mood={words().mood}
      move={words().move}
      thinking={words().thinking}
      contextKey={`${props.analysis.review.id}:${props.analysis.ply}`}
    />
  );
}

function CoachReviewFigures(props: {
  readonly analysis: ReviewProps;
}): JSX.Element {
  return (
    <Section purpose="reviewFindings">
      <MoveAnalysis
        purpose="summary"
        review={props.analysis.review}
        ply={props.analysis.ply}
        onSeek={props.analysis.onSeek}
      />
    </Section>
  );
}

const REPORT_TEST_ID = 'coach-review-report';

function ReportWords(props: { readonly analysis: ReviewProps }): JSX.Element {
  return (
    <>
      <Guidance
        message={props.analysis.review.summary.message}
        mood={props.analysis.review.summary.mood}
        contextKey={`${props.analysis.review.id}:report`}
        purpose="assessment"
      />
      <MoveAnalysis
        purpose="report"
        review={props.analysis.review}
        ply={props.analysis.ply}
        onSeek={props.analysis.onSeek}
      />
    </>
  );
}

function CoachReviewReport(
  props: ReviewProps & { readonly opened: boolean }
): JSX.Element {
  const [open, setOpen] = createSignal(untrack(() => props.opened));
  return (
    <Surface
      purpose="review"
      visible={open()}
      onClose={() => setOpen(false)}
      title={<Trans>Game review</Trans>}
      dataSet={{ component: 'CoachReviewReport', testid: REPORT_TEST_ID }}
    >
      <Section purpose="chapter">
        <Show
          when={reviewRead(props.review)}
          fallback={<ReportWords analysis={props} />}
        >
          <ReportWords analysis={props} />
          <Action
            label={<Trans>Start review</Trans>}
            task="play"
            run={() => {
              props.onSeek(1);
              setOpen(false);
            }}
            dataSet={{ testid: 'coach-review-start' }}
          />
        </Show>
      </Section>
    </Surface>
  );
}

/** The coach's words, figures and report beside a finished game's board. */
export function CoachReviewPanel(
  props: ReviewProps & { readonly opened: boolean }
): JSX.Element {
  return (
    <>
      <CoachReviewLine analysis={props} />
      <CoachReviewFigures analysis={props} />
      <CoachReviewReport
        review={props.review}
        ply={props.ply}
        onSeek={props.onSeek}
        opened={props.opened}
      />
    </>
  );
}
