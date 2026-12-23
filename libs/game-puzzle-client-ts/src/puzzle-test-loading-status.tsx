import type { PuzzlePickSource } from '@libs/game-puzzle-shared-ts/next-puzzle-selection';
import type { PuzzlePickState } from '@libs/game-puzzle-shared-ts/pick-state';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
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

function pickStatusLabel(selection: PuzzleTestLoadingStatusProps): string {
  return [
    `pick=${selection.nextId ?? 'null'}`,
    `pickState=${selection.pickState}`,
    `active=${selection.activePuzzleId ?? 'null'}`,
    `banded=${String(selection.bandedCount)}`,
    `fallback=${String(selection.fallbackCount)}`,
    `pool=${selection.poolReady ? 'ready' : 'pending'}`,
    `loading=${selection.loading ? '1' : '0'}`,
    `window=${String(selection.halfWindow)}`,
    `source=${selection.source ?? 'none'}`,
    `rated=${selection.rated ? '1' : '0'}`,
  ].join(' ');
}

export function PuzzleTestLoadingStatus(props: {
  selection: PuzzleTestLoadingStatusProps;
}): JSX.Element {
  return (
    <Show when={PUZZLE_TEST_ENABLED}>
      <Supplement purpose="diagnostic" testId="chess-puzzle-pick-status">
        {pickStatusLabel(props.selection)}
      </Supplement>
    </Show>
  );
}
