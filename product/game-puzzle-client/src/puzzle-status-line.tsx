import {
  type CompanionMood,
  Guidance,
} from '@platform/game-companion-client/guidance';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { PuzzleClockLabel } from './puzzle-clock-label';
import type { PuzzleStageScreenViewProps } from './puzzle-play-screen-model';
import { RatingDelta } from './puzzle-rating-delta';
import { PuzzleStatusHeader } from './puzzle-status-header';

function StatusLineTrailing(props: {
  readonly attempt: PuzzleStageScreenViewProps;
}): JSX.Element {
  const change = (): number | null =>
    typeof props.attempt.ratingChange === 'number' &&
    !(
      puzzleShowsResult(props.attempt) &&
      props.attempt.result.completion !== null
    )
      ? props.attempt.ratingChange
      : null;
  return (
    <>
      <Show when={change() !== null}>
        <Status
          meaning="neutral"
          label={<RatingDelta delta={change() ?? 0} />}
          dataSet={{ testid: 'chess-puzzle-feed-rating-change' }}
        />
      </Show>
      <Show when={props.attempt.ratingChange === 'unrated'}>
        <Status
          meaning="neutral"
          label={<Trans>Unrated</Trans>}
          dataSet={{ testid: 'chess-puzzle-feed-unrated-label' }}
        />
      </Show>
      <PuzzleClockLabel elapsedMs={props.attempt.elapsedMs} />
    </>
  );
}

export function puzzleShowsResult(props: PuzzleStageScreenViewProps): boolean {
  return (
    !props.spectator &&
    (props.status === 'solved' ||
      props.status === 'revealed' ||
      props.status === 'skipped')
  );
}

export function finishedAfterFailing(
  props: PuzzleStageScreenViewProps
): boolean {
  return (
    props.status === 'solved' && props.result.completion?.outcome === 'failed'
  );
}

function statusMood(
  kind: PuzzleStageScreenViewProps['statusKind'],
  correct: boolean | undefined
): CompanionMood {
  if (kind === 'solved' || correct === true) return 'pleased';
  return kind === 'failed' ? 'kind' : 'calm';
}

/**
 * The board's one status line: whose move it is or how the attempt stands,
 * the companion's words about it under that, and the clock at its end. A line
 * finished after a wrong move has the companion say why it still counts as
 * failed, in the room the bubble already keeps, so the board never moves.
 */
export function PuzzleStatusLine(props: {
  readonly attempt: PuzzleStageScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  const message = (): string =>
    finishedAfterFailing(props.attempt)
      ? t`You finished the line, but this one counts as failed. Another try is unrated.`
      : props.attempt.companion.message;
  return (
    <Guidance
      message={message()}
      prompt={
        props.attempt.spectator ? undefined : props.attempt.companion.prompt
      }
      contextKey={props.attempt.companion.contextKey}
      waiting={props.attempt.companionResolving}
      speaker={props.attempt.speaker}
      mood={
        props.attempt.companion.mood ??
        statusMood(props.attempt.statusKind, props.attempt.correct)
      }
      purpose="puzzle"
      evidence={props.attempt.companion.handles}
      subject={
        <PuzzleStatusHeader
          kind={props.attempt.statusKind}
          solutionShown={props.attempt.status === 'revealed'}
          solverSide={props.attempt.solverSide ?? null}
          correct={props.attempt.correct}
          retryOpen={props.attempt.status === 'wrong'}
          solvedLate={finishedAfterFailing(props.attempt)}
          trailing={<StatusLineTrailing attempt={props.attempt} />}
        />
      }
    />
  );
}
