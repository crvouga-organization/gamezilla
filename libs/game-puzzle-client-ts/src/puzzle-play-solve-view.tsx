import { PuzzleTasks } from '@pkgs/game-companion-client-ts/puzzle-tasks';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

import type { PuzzleStageScreenViewProps } from './puzzle-play-screen-model';

/** What is left of the solver's rated allowance today. */
export function PuzzleAllowance(props: { label: string }): JSX.Element {
  return (
    <Show when={props.label.length > 0}>
      <Section purpose="hint">
        <Narrative purpose="metadata" testId="chess-puzzle-remaining-today">
          {props.label}
        </Narrative>
      </Section>
    </Show>
  );
}

export function puzzleShareRun(
  attempt: Pick<PuzzleStageScreenViewProps, 'share'>
): (() => void) | undefined {
  const link = attempt.share;
  return link ? () => link.onShare() : undefined;
}

export function PuzzleSolveActions(props: {
  readonly attempt: PuzzleStageScreenViewProps;
}): JSX.Element {
  return (
    <Section purpose="playActions">
      <PuzzleTasks
        status={props.attempt.status}
        hintStage={props.attempt.hintStage}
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
    PuzzleStageScreenViewProps,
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
