import type { GameFrameBoardSession } from '@platform/turn-game-shared/game-frame';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { useRandom } from '@platform/uuid-client/solid';
import { decodePosition } from '@product/word-tiles-shared/word-tiles-position';
import type { JSX } from '@solidjs/web';
import { useWordTilesLexicon } from './use-word-tiles-lexicon';
import {
  createWordTilesSession,
  WordTilesBoardView,
} from './word-tiles-board-view';

function usePinnedLexicon(props: GameBoardProps) {
  return useWordTilesLexicon(
    () => decodePosition(props.position)?.lexicon ?? ''
  );
}

export function createWordTilesBoard(
  props: GameBoardProps
): Required<GameFrameBoardSession<JSX.Element>> {
  return createWordTilesSession(props, {
    lexicon: usePinnedLexicon(props),
    random: useRandom(),
  });
}

/**
 * The whole session as one board, for screens that show a game without
 * the frame around it (matched games, a game's history).
 */
export function WordTilesBoard(props: GameBoardProps): JSX.Element {
  const lexicon = usePinnedLexicon(props);
  const random = useRandom();
  return (
    <WordTilesBoardView
      onBrowse={props.onBrowse}
      simulation={props.simulation}
      position={props.position}
      playedMoves={props.playedMoves}
      completedReplay={props.completedReplay}
      replay={props.replay}
      finalPosition={props.finalPosition}
      seats={props.seats}
      lastAction={props.lastAction}
      orientation={props.orientation}
      interactive={props.interactive}
      sound={props.sound}
      syncKey={props.syncKey}
      onAction={props.onAction}
      testId={props.testId}
      setup={props.setup}
      hand={
        !props.interactive &&
        (props.completedReplay !== undefined || props.replayMoves !== undefined)
          ? null
          : props.hand
      }
      committed={props.committed}
      commitment={props.commitment}
      drawToAnswer={props.drawToAnswer}
      arrival={props.arrival}
      suggested={props.suggested}
      lexicon={lexicon.state()}
      onRetryLexicon={lexicon.retry}
      random={random}
    />
  );
}
