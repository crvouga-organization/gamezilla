import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import type { PuzzlePickSource } from '@product/game-puzzle-shared/next-puzzle-selection';
import type { PuzzlePickState } from '@product/game-puzzle-shared/pick-state';

import type { JSX } from '@solidjs/web';
import { PUZZLE_TEST_ENABLED } from './puzzle-test-enabled';

export type PuzzleTestLoadingStatusProps = {
  myId: string;
  nextId: string | null;
  activePuzzleId: string | null;
  pickState: PuzzlePickState;
  bandedCount: number;
  fallbackCount: number;
  poolReady: boolean;
  loading: boolean;
  /** §9 half-window the pick used (widens with RD). */
  halfWindow: number;
  /** Where the pick came from: `unseen` / `widened` / `exhausted`. */
  source: PuzzlePickSource | null;
  /** False once this puzzle has already moved the rating (§8 / §9). */
  rated: boolean;
};

function pickStatusLabel(props: PuzzleTestLoadingStatusProps): string {
  return [
    `pick=${props.nextId ?? 'null'}`,
    `pickState=${props.pickState}`,
    `active=${props.activePuzzleId ?? 'null'}`,
    `banded=${String(props.bandedCount)}`,
    `fallback=${String(props.fallbackCount)}`,
    `pool=${props.poolReady ? 'ready' : 'pending'}`,
    `loading=${props.loading ? '1' : '0'}`,
    `window=${String(props.halfWindow)}`,
    `source=${props.source ?? 'none'}`,
    `rated=${props.rated ? '1' : '0'}`,
  ].join(' ');
}

export function PuzzleTestLoadingStatus(props: {
  selection: PuzzleTestLoadingStatusProps;
}): JSX.Element {
  if (!PUZZLE_TEST_ENABLED) return <></>;
  return (
    <Supplement purpose="diagnostic" testId="chess-puzzle-pick-status">
      {pickStatusLabel(props.selection)}
    </Supplement>
  );
}
