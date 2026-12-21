import type { PuzzleStatusKind } from '@libs/game-puzzle-shared-ts/status-kind';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Signal } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

function statusLabel(kind: PuzzleStatusKind): JSX.Element | null {
  switch (kind) {
    case 'loading':
      return <Trans>Loading puzzle…</Trans>;
    case 'empty':
      return <Trans>No puzzles left</Trans>;
    case 'offline':
      return <Trans>Waiting for puzzles</Trans>;
    case 'limited':
      return <Trans>Daily limit reached</Trans>;
    case 'waiting':
      return <Trans>Waiting for the host</Trans>;
    case 'started':
      return <Trans>Started</Trans>;
    case 'failed':
      return <Trans>Failed</Trans>;
    case 'skipped':
      return <Trans>Skipped</Trans>;
    case 'solved':
      return <Trans>Solved</Trans>;
    default:
      return assert.never(status, 'unhandled puzzle status kind');
  }
}

function yourTurnLabel(side: string, correct: boolean): JSX.Element {
  return correct ? (
    <Trans>Correct · {side} to move</Trans>
  ) : (
    <Trans>{side} to move</Trans>
  );
}

export type PuzzleStatusHeaderProps = {
  kind: PuzzleStatusKind;
  /** A revealed attempt teaches the line rather than reporting a wrong move. */
  solutionShown?: boolean | undefined;
  /**
   * The solver's side, as the game names it: the `started` label becomes
   * the §5 "your turn" prompt.
   */
  solverSide?: string | null;
  /**
   * The solver's last move was right and the line goes on: the turn pill
   * says so in the success colour instead of the plain accent.
   */
  correct?: boolean | undefined;
  /**
   * Solved only after a wrong move: the line leads with that, in the
   * failed mark, never a plain "Solved" over a failed attempt.
   */
  solvedLate?: boolean | undefined;
  /**
   * A wrong move with Retry still open: the line says what happened, not
   * that the attempt is over ("Failed" waits for the result).
   */
  retryOpen?: boolean | undefined;
  /** Right-aligned slot, e.g. the puzzle clock. */
  trailing?: JSX.Element;
};

function shownKind(props: PuzzleStatusHeaderProps): PuzzleStatusKind {
  return props.solvedLate === true && props.kind === 'solved'
    ? 'failed'
    : props.kind;
}

function attemptMeaning(
  props: PuzzleStatusHeaderProps
): 'success' | 'failure' | undefined {
  if (props.solutionShown) return undefined;
  const kind = shownKind(props);
  if (kind === 'solved') return 'success';
  return kind === 'failed' ? 'failure' : undefined;
}

function attemptWords(props: PuzzleStatusHeaderProps): JSX.Element {
  return (
    <Narrative
      purpose="attempt"
      meaning={attemptMeaning(props)}
      testId="chess-puzzle-status-label"
    >
      <Show
        when={
          !props.solutionShown && props.kind === 'started'
            ? props.solverSide
            : null
        }
        fallback={
          props.solutionShown ? (
            <Trans>Solution shown</Trans>
          ) : props.retryOpen === true && props.kind === 'failed' ? (
            <Trans>Wrong move</Trans>
          ) : (
            statusLabel(shownKind(props))
          )
        }
      >
        {(side) => (
          <Phrase
            purpose="instruction"
            meaning={props.correct === true ? 'success' : undefined}
            testId="chess-puzzle-your-move"
            dataSet={{ correct: String(props.correct === true) }}
          >
            {yourTurnLabel(side(), props.correct === true)}
          </Phrase>
        )}
      </Show>
    </Narrative>
  );
}

function marked(props: PuzzleStatusHeaderProps): boolean {
  const kind = shownKind(props);
  return !props.solutionShown && kind !== 'loading' && kind !== 'started';
}

/**
 * The status line's headline: whose move it is, or how the attempt stands.
 * A solve is said in the success colour and a miss in the destructive one,
 * each with its mark, so the outcome reads before the words do.
 */
export function PuzzleStatusHeader(
  props: PuzzleStatusHeaderProps
): JSX.Element {
  return (
    <Section purpose="scoreboard" testId="chess-puzzle-status-row">
      <Section purpose="score">
        <Show when={marked(props)} fallback={attemptWords(props)}>
          <Signal event="attempt" attempt={shownKind(props)} />
          {attemptWords(props)}
        </Show>
      </Section>
      <Section purpose="heading">{props.trailing}</Section>
    </Section>
  );
}
