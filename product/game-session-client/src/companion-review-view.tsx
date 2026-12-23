import { plural, t } from '@lingui/core/macro';
import { MoveAnalysis } from '@platform/game-companion-client/analysis';
import {
  type AssessedMove,
  type CompanionPrompt,
  Guidance,
} from '@platform/game-companion-client/guidance';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  type CompanionWords,
  isNotable,
  keyMoments,
  type MoveGrade,
  type MoveVerdict,
} from '@platform/turn-game-shared/game-companion';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';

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
  return !review.retry && review.verdicts.length >= review.total;
}

export function CompanionReviewStatus(props: {
  readonly review: CompanionReview;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <Show when={props.review.retry} keyed fallback={props.children}>
      {(retry) => (
        <Section purpose="reviewFindings">
          <Narrative purpose="annotation" meaning="failure" update="urgent">
            <Trans>Analysis failed. You can still replay the game.</Trans>
          </Narrative>
          <Action
            purpose="alternative"
            label={<Trans>Retry analysis</Trans>}
            run={retry}
            dataSet={{ testid: 'companion-review-retry' }}
          />
        </Section>
      )}
    </Show>
  );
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

export function reviewMoments(
  review: CompanionReview | null | undefined
): readonly number[] {
  return review && reviewRead(review)
    ? keyMoments(review.verdicts, ownSide(review)?.side)
    : [];
}

function momentsLine(review: CompanionReview): string {
  const count = reviewMoments(review).length;
  if (count === 0) return t`Step through and I'll walk you through it.`;
  return plural(count, {
    one: 'Step through with me — there is # key moment.',
    other: 'Step through with me — there are # key moments.',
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
    const words = t`Here, ${label} was stronger.`;
    return { ...SAID, message: `${words} ${reason}`.trim(), mood: 'curious' };
  }
  if (ply === 0)
    return { ...SAID, message: momentsLine(review), mood: 'pleased' };
  const verdict = review.verdicts[ply - 1];
  return verdict === undefined
    ? { message: '', mood: 'thinking', move: null, thinking: true }
    : { ...verdict, move: verdict, thinking: false };
}

function reviewPrompt(
  { review, ply }: ReviewProps,
  message: string
): CompanionPrompt {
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
    message,
    exactOnly: ply > 0 || pointed,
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
      prompt={
        props.covered
          ? undefined
          : reviewPrompt(props.analysis, words().message)
      }
      message={words().message}
      mood={words().mood}
      move={words().move}
      thinking={words().thinking}
      contextKey={`${props.analysis.review.id}:${props.analysis.ply}`}
    />
  );
}

function CompanionReviewFigures(props: {
  readonly covered: boolean;
  readonly analysis: ReviewProps;
}): JSX.Element {
  return (
    <Section purpose="reviewFindings">
      <MoveAnalysis
        purpose="summary"
        jumpEnabled={!props.covered}
        review={props.analysis.review}
        ply={props.analysis.ply}
        onSeek={props.analysis.onSeek}
      />
    </Section>
  );
}

const REPORT_TEST_ID = 'companion-review-report';

function ReportWords(props: {
  readonly analysis: ReviewProps;
  readonly opened: boolean;
  readonly close: () => void;
}): JSX.Element {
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
          message: props.analysis.review.summary.message,
          exactOnly: true,
          query: { concept: 'reviewReport' },
        }}
      />
      <MoveAnalysis
        purpose="report"
        jumpEnabled={props.opened}
        afterJump={props.close}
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
        <ReportWords
          analysis={props}
          opened={props.opened}
          close={props.close}
        />
        <Show when={reviewRead(props.review)}>
          <Action
            purpose="primary"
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

/** The companion's words, figures and report beside a finished game's board. */
export function CompanionReviewPanel(
  props: ReviewProps & { readonly opened: boolean }
): JSX.Element {
  const [open, setOpen] = createSignal(untrack(() => props.opened));
  return (
    <CompanionReviewStatus review={props.review}>
      <CompanionReviewLine analysis={props} covered={open()} />
      <CompanionReviewFigures analysis={props} covered={open()} />
      <Show when={!open()}>
        <Action
          label={<Trans>View report</Trans>}
          purpose="support"
          scope="item"
          run={() => {
            props.onSeek(props.ply);
            setOpen(true);
          }}
          dataSet={{ testid: 'companion-review-open' }}
        />
      </Show>
      <CompanionReviewReport
        review={props.review}
        ply={props.ply}
        onSeek={props.onSeek}
        opened={open()}
        close={() => setOpen(false)}
      />
    </CompanionReviewStatus>
  );
}
