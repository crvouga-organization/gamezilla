import { t } from '@lingui/core/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { SHARED_GAME_SCREEN } from './shared-game-screens';

/**
 * Puzzle stats from History, presentational: one support action that opens
 * the puzzle stats screen for a game that offers both played games and
 * puzzles. `onOpen` receives the puzzle stats screen key. The control is
 * named like a menu choice (`game-choice-<screen>`).
 */
export function GameHistoryHomeScreenView(props: {
  readonly onOpen: (screen: string) => void;
}): JSX.Element {
  return (
    <Action
      scope="item"
      purpose="support"
      label={t`Puzzle stats`}
      run={() => props.onOpen(SHARED_GAME_SCREEN.puzzleStats)}
      dataSet={{ testid: Handles.gameChoice(SHARED_GAME_SCREEN.puzzleStats) }}
    />
  );
}
