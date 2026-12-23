import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { Show, untrack } from 'solid-js';
import type { PuzzleAttempt } from './puzzle-client';
import { PUZZLE_TEST_ENABLED } from './puzzle-test-enabled';

function watchProbe(attempt: PuzzleAttempt): string {
  return [
    `spectating=${attempt.spectating() ? '1' : '0'}`,
    `leads=${attempt.leadsPuzzle() ? '1' : '0'}`,
    `kind=${attempt.statusKind()}`,
    `clock=${attempt.clockElapsedMs() ?? '-'}`,
    `recs=${attempt.suggestionsProbe()}`,
  ].join(' ');
}

/**
 * Hidden probes of the attempt on the board, for every game's scenarios
 * (test builds only, the same gate as the review's): the side the board
 * faces, the solver's next move while they may move,
 * `status|interactive|solveIdx|line|next|hintStage|rating|themes`, the
 * position shown, and who watches with the puzzle clock.
 */
export function PuzzleTestProbes(props: {
  readonly attempt: PuzzleAttempt;
}): JSX.Element {
  const a = untrack(() => props.attempt);
  const next = (): string => a.nextAction() ?? '';
  return (
    <Show when={PUZZLE_TEST_ENABLED}>
      <Supplement purpose="diagnostic" testId="chess-puzzle-board-orientation">
        {a.solverSide()}
      </Supplement>
      <Supplement purpose="diagnostic" testId="chess-puzzle-expected-uci">
        {a.interactive() ? next() : ''}
      </Supplement>
      <Supplement
        purpose="diagnostic"
        testId="chess-puzzle-test-debug"
      >{`${a.status()}|${a.interactive() ? '1' : '0'}|${a.solveIdx()}|${a.line()}|${next()}|${a.hintStage()}|${a.rating()}|${a.themes().join(',')}`}</Supplement>
      <Supplement purpose="diagnostic" testId="chess-puzzle-test-fen">
        {a.position() ?? ''}
      </Supplement>
      <Supplement purpose="diagnostic" testId="chess-puzzle-test-spectator">
        {watchProbe(a)}
      </Supplement>
    </Show>
  );
}
