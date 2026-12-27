import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Heading, Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  Status,
  Supplement,
} from '@platform/ui-semantic-client/semantic-status';
import { PuzzleScore } from '@product/game-board-ui-client/composition';
import { PuzzleReview } from '@product/game-companion-client/puzzle-tasks';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { For, Match, Show, Switch } from 'solid-js';
import type { PuzzleFeedStageScreenViewProps } from './puzzle-feed-play-screen-model';
import { puzzleShareRun } from './puzzle-feed-play-solve-view';
import { PuzzleRating } from './puzzle-rating';
import { finishedAfterFailing } from './puzzle-status-line';
import { PuzzleSummaryCard } from './puzzle-summary-card';

function ResultTitle(props: {
  readonly attempt: PuzzleFeedStageScreenViewProps;
}): JSX.Element {
  return (
    <Switch fallback={<Trans>Puzzle skipped</Trans>}>
      <Match when={finishedAfterFailing(props.attempt)}>
        <Trans>Attempt recorded as failed</Trans>
      </Match>
      <Match when={props.attempt.status === 'solved'}>
        <Phrase purpose="citation" meaning="reward">
          <Trans>Puzzle solved!</Trans>
        </Phrase>
      </Match>
      <Match when={props.attempt.status === 'revealed'}>
        <Trans>Solution shown</Trans>
      </Match>
    </Switch>
  );
}

function ResultCaption(props: {
  readonly attempt: PuzzleFeedStageScreenViewProps;
}): JSX.Element {
  return (
    <Switch
      fallback={<Trans>You left this one. It stays in your game log.</Trans>}
    >
      <Match when={finishedAfterFailing(props.attempt)}>
        <Trans>
          The first try already counts as failed, and finishing the line does
          not change that. You can try again as often as you like, unrated.
        </Trans>
      </Match>
      <Match when={props.attempt.status === 'solved'}>
        <Show
          when={props.attempt.hintStage === 'none' && !props.attempt.helped}
          fallback={<Trans>You finished the line with a hint.</Trans>}
        >
          <Trans>You found every move of the line.</Trans>
        </Show>
      </Match>
      <Match when={props.attempt.status === 'revealed'}>
        <Trans>The attempt counts as failed. Step through the line.</Trans>
      </Match>
    </Switch>
  );
}

function ResultFacts(props: {
  readonly attempt: Pick<
    PuzzleFeedStageScreenViewProps,
    'themeLabel' | 'result'
  >;
}): JSX.Element {
  const themeLabel = (theme: string): string =>
    props.attempt.themeLabel?.(theme) ?? theme;
  return (
    <Section purpose="commands">
      <Show when={props.attempt.result.puzzleRating > 0}>
        <PuzzleRating
          rating={props.attempt.result.puzzleRating}
          prefix={t`Puzzle`}
          testId={Handles.puzzleFeedBoardElo}
        />
      </Show>
      <Show when={props.attempt.result.themes.length > 0}>
        <Section purpose="resultTopics" testId={Handles.puzzleFeedPuzzleThemes}>
          <For each={props.attempt.result.themes}>
            {(theme) => <Status meaning="neutral" label={themeLabel(theme)} />}
          </For>
        </Section>
      </Show>
    </Section>
  );
}

/**
 * What the finished puzzle did to the solver's rating and streak, on the
 * title's line: the first thing read on every size, never scrolled away
 * with the moves.
 */
export function PuzzleResultStanding(props: {
  readonly attempt: PuzzleFeedStageScreenViewProps;
}): JSX.Element {
  return (
    <>
      <Show
        when={
          props.attempt.status === 'solved' &&
          props.attempt.result.completion?.outcome === 'solved' &&
          props.attempt.result.completion.stars
        }
      >
        {(stars) => <PuzzleScore stars={stars()} compact />}
      </Show>
      <Show when={props.attempt.result.completion} keyed>
        {(completion) => (
          <PuzzleSummaryCard
            completion={completion}
            displayRating={props.attempt.result.displayRating}
            provisional={props.attempt.result.provisional}
          />
        )}
      </Show>
    </>
  );
}

/** What the finished puzzle was: its rating and themes, over the moves. */
export function PuzzleResultInfo(props: {
  readonly attempt: PuzzleFeedStageScreenViewProps;
}): JSX.Element {
  return (
    <Section purpose="outcome">
      <ResultFacts attempt={props.attempt} />
    </Section>
  );
}

/**
 * The result, under the board that keeps the puzzle's last move:
 * how it went (solved, the solution shown, skipped), the rating it made,
 * and what next. The status line over the board carries the companion's words
 * about it, and what the attempt did to the rating when it has no rated
 * summary (a skip).
 */
export function PuzzleResultSummary(props: {
  readonly attempt: PuzzleFeedStageScreenViewProps;
}): JSX.Element {
  return (
    <Section
      purpose="review"
      dataSet={{
        testid: Handles.puzzleFeedSummary,
        outcome: props.attempt.status,
      }}
    >
      <Supplement purpose="description">
        <Heading purpose="topic">
          <ResultTitle attempt={props.attempt} />
        </Heading>
      </Supplement>
      <Supplement purpose="description">
        <ResultCaption attempt={props.attempt} />
      </Supplement>
      <PuzzleReview
        status={props.attempt.status}
        failed={finishedAfterFailing(props.attempt)}
        onNext={props.attempt.onNext}
        nextLabel={props.attempt.nextLabel}
        onRetry={props.attempt.onRetry}
        navigation={
          props.attempt.line.plies.length > 0
            ? props.attempt.line.nav
            : undefined
        }
        onShare={puzzleShareRun(props.attempt)}
      />
    </Section>
  );
}
