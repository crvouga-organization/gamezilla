import { deferredComponent } from '@platform/async-client/deferred-component';
import { usePuzzleGame } from '@product/game-puzzle-client/puzzle-game-context';
import type { JSX } from '@solidjs/web';
import { GameHistoryHomeScreenView } from './game-history-home-screen-view';
import { SHARED_GAME_SCREEN } from './shared-game-screens';

const GameHistory = deferredComponent(
  () => import('@product/game-session-client/game-history'),
  'GameHistory'
);

/** Games with puzzles open the same archive, with a shortcut to puzzle stats. */
export function GameHistoryHomeScreen(props: {
  onOpen: (screen: string) => void;
  onBack: () => void;
}): JSX.Element {
  const { gameId } = usePuzzleGame();
  return (
    <GameHistory
      gameId={gameId}
      onPlayFriends={() => props.onOpen(SHARED_GAME_SCREEN.vsHuman)}
      onBack={props.onBack}
      puzzleStats={() => <GameHistoryHomeScreenView onOpen={props.onOpen} />}
    />
  );
}
