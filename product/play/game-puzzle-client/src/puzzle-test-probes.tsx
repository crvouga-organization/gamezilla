import { Supplement } from '@platform/ui-semantic-client/semantic-status';

import type { JSX } from '@solidjs/web';
import type { PuzzleAttempt } from './puzzle-feed-client';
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
  if (!PUZZLE_TEST_ENABLED) return <></>;
  const a = props.attempt;
  const next = (): string => a.nextAction() ?? '';
  return (
    <>
      <Supplement purpose="diagnostic" testId="puzzle-feed-board-orientation">
        {a.solverSide()}
      </Supplement>
      <Supplement purpose="diagnostic" testId="puzzle-feed-expected-action">
        {a.interactive() ? next() : ''}
      </Supplement>
      <Supplement
        purpose="diagnostic"
        testId="puzzle-feed-test-debug"
      >{`${a.status()}|${a.interactive() ? '1' : '0'}|${a.solveIdx()}|${a.line()}|${next()}|${a.hintStage()}|${a.rating()}|${a.themes().join(',')}`}</Supplement>
      <Supplement purpose="diagnostic" testId="puzzle-feed-test-position">
        {a.position() ?? ''}
      </Supplement>
      <Supplement purpose="diagnostic" testId="puzzle-feed-test-spectator">
        {watchProbe(a)}
      </Supplement>
    </>
  );
}
