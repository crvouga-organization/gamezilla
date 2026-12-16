import { plural, t } from '@lingui/core/macro';
import { MoveAnalysis } from '@pkgs/game-companion-client-ts/analysis';
import {
  type AssessedMove,
  type CompanionPrompt,
  Guidance,
} from '@pkgs/game-companion-client-ts/guidance';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  type CompanionWords,
  isNotable,
  keyMoments,
  type MoveGrade,
  type MoveVerdict,
} from '@pkgs/turn-game-shared-ts/game-companion';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show, untrack } from 'solid-js';
import type { CompanionReading } from './use-companion-reading';
import { currentReviewQuery } from './use-companion-review';

export type CompanionReviewSide = {
  readonly side: GameSide;
  readonly name: string;
  readonly you: boolean;
};

export type CompanionReview = CompanionReading & {
  readonly id: string;
  readonly sides: readonly CompanionReviewSide[];
  readonly pointed: {
    readonly ply: number;
    readonly label: string;
    readonly reason: string;
  } | null;
  readonly onPoint: (verdict: MoveVerdict | null) => void;
};

type ReviewProps = {
  readonly review: CompanionReview;
  readonly ply: number;
  readonly onSeek: (ply: number) => void;
};

export function reviewRead(review: CompanionReading): boolean {
  return review.verdicts.length >= review.total;
}

export function notableGrade(
  verdict: MoveVerdict | undefined
): MoveGrade | undefined {
  return verdict !== undefined && isNotable(verdict.grade)
    ? verdict.grade
    : undefined;
}

function ownSide(review: CompanionReview): CompanionReviewSide | undefined {
  return review.sides.find((side) => side.you);
}

function momentsLine(review: CompanionReview): string {
  const count = keyMoments(review.verdicts, ownSide(review)?.side).length;
  if (!reviewRead(review) || count === 0)
    return t`Step through it and I'll tell you what I see.`;
  return plural(count, {
    one: 'Step through it with me. Watch for # key moment.',
    other: 'Step through it with me. Watch for # key moments.',
  });
}

type Words = CompanionWords & {
  readonly move: AssessedMove | null;
  readonly thinking: boolean;
};

const SAID: Pick<Words, 'move' | 'thinking'> = { move: null, thinking: false };

function wordsAt(review: CompanionReview, ply: number): Words {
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

function reviewPrompt({ review, ply }: ReviewProps): CompanionPrompt {
  const pointed = review.pointed?.ply === ply;
  const verdict = review.verdicts[ply - 1];
  const query = pointed
    ? { concept: 'reviewBetter' }
    : ply === 0
      ? { concept: 'reviewStarted' }
      : (currentReviewQuery(review.id, ply, review) ?? {
          concept: !verdict
            ? 'observing'
            : ply === review.total
              ? 'reviewEnded'
              : 'moveReviewed',
        });
  return {
    scope: 'review',
    key: [review.id, ply, query.concept].join(':'),
    query,
  };
}

function CompanionReviewLine(props: {
  readonly covered: boolean;
  readonly analysis: ReviewProps;
}): JSX.Element {
  const words = createMemo(() =>
    wordsAt(props.analysis.review, props.analysis.ply)
  );
  return (
    <Guidance
      purpose="analysis"
      prompt={props.covered ? undefined : reviewPrompt(props.analysis)}
      message={words().message}
      mood={words().mood}
      move={words().move}
      thinking={words().thinking}
      contextKey={`${props.analysis.review.id}:${props.analysis.ply}`}
    />
  );
}

function CompanionReviewFigures(props: {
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

const REPORT_TEST_ID = 'companion-review-report';

function ReportWords(props: { readonly analysis: ReviewProps }): JSX.Element {
  return (
    <>
      <Guidance
        message={props.analysis.review.summary.message}
        mood={props.analysis.review.summary.mood}
        contextKey={`${props.analysis.review.id}:report`}
        purpose="assessment"
        prompt={{
          scope: 'review',
          key: `${props.analysis.review.id}:report`,
          query: { concept: 'reviewReport' },
        }}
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

function CompanionReviewReport(
  props: ReviewProps & { readonly opened: boolean; readonly close: () => void }
): JSX.Element {
  return (
    <Surface
      purpose="review"
      visible={props.opened}
      onClose={props.close}
      title={<Trans>Game review</Trans>}
      dataSet={{ component: 'CompanionReviewReport', testid: REPORT_TEST_ID }}
    >
      <Section purpose="chapter">
        <ReportWords analysis={props} />
        <Show when={reviewRead(props.review)}>
          <Action
            label={<Trans>Start review</Trans>}
            task="play"
            run={() => {
              props.onSeek(1);
              props.close();
            }}
            dataSet={{ testid: 'companion-review-start' }}
          />
        </Show>
      </Section>
    </Surface>
  );
}

export function CompanionResultGuidance(props: {
  readonly review: CompanionReview;
  readonly prompt?: CompanionPrompt | undefined;
}): JSX.Element {
  return (
    <Guidance
      prompt={props.prompt}
      message={props.review.summary.message}
      mood={props.review.summary.mood}
      contextKey={`${props.review.id}:result`}
      purpose="summary"
      settled={reviewRead(props.review)}
    />
  );
}

/** The companion's words, figures and report beside a finished game's board. */
export function CompanionReviewPanel(
  props: ReviewProps & { readonly opened: boolean }
): JSX.Element {
  const [open, setOpen] = createSignal(untrack(() => props.opened));
  return (
    <>
      <CompanionReviewLine analysis={props} covered={open()} />
      <CompanionReviewFigures analysis={props} />
      <CompanionReviewReport
        review={props.review}
        ply={props.ply}
        onSeek={props.onSeek}
        opened={open()}
        close={() => setOpen(false)}
      />
    </>
  );
}
