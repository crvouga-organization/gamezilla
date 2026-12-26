import { Trans } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { PuzzleTasks } from '@product/game-companion-client/puzzle-tasks';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

import type { PuzzleFeedStageScreenViewProps } from './puzzle-feed-play-screen-model';

/** What is left of the solver's rated allowance today. */
export function PuzzleAllowance(props: { label: string }): JSX.Element {
  return (
    <Show when={props.label.length > 0}>
      <Narrative purpose="metadata" testId="puzzle-feed-remaining-today">
        {props.label}
      </Narrative>
    </Show>
  );
}

export function puzzleShareRun(
  attempt: Pick<PuzzleFeedStageScreenViewProps, 'share'>
): (() => void) | undefined {
  const link = attempt.share;
  return link ? () => link.onShare() : undefined;
}

export function PuzzleSolveActions(props: {
  readonly attempt: PuzzleFeedStageScreenViewProps;
}): JSX.Element {
  return (
    <Section purpose="playActions">
      <PuzzleTasks
        status={props.attempt.status}
        hintStage={props.attempt.hintStage}
        ideaShown={props.attempt.ideaShown}
        canGoForward={props.attempt.canGoForward}
        onHint={props.attempt.onHint}
        onSolution={props.attempt.onSolution}
        onRetry={props.attempt.onRetry}
        onSkip={props.attempt.onSkip}
        onNext={props.attempt.onNext}
        navigation={props.attempt.line.nav}
        onShare={puzzleShareRun(props.attempt)}
      />
    </Section>
  );
}

/**
 * Says to a listener that the board shows an earlier move. On screen the
 * line's highlighted move and the bar's "Latest" say it, so nothing is
 * added over the board and it never moves.
 */
export function EarlierPosition(props: {
  readonly attempt: Pick<
    PuzzleFeedStageScreenViewProps,
    'canGoForward' | 'spectator'
  >;
}): JSX.Element {
  return (
    <Show when={props.attempt.canGoForward && !props.attempt.spectator}>
      <Supplement purpose="announcement">
        <Trans>The board shows an earlier move.</Trans>
      </Supplement>
    </Show>
  );
}
