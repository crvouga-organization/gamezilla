import { decodePosition } from '@libs/word-tiles-shared-ts/word-tiles-position';
import type { GameFrameBoardSession } from '@pkgs/turn-game-shared-ts/game-frame';
import type { GameBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import { useRandom } from '@pkgs/uuid-client-ts/solid';
import type { JSX } from '@solidjs/web';
import { merge } from 'solid-js';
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

export function WordTilesStandaloneBoard(props: GameBoardProps): JSX.Element {
  return WordTilesBoard(
    merge(props, {
      get hand() {
        return props.publicActions && !props.interactive ? null : props.hand;
      },
    })
  );
}

export function WordTilesBoard(props: GameBoardProps): JSX.Element {
  const lexicon = usePinnedLexicon(props);
  const random = useRandom();
  return (
    <WordTilesBoardView
      onBrowse={props.onBrowse}
      simulation={props.simulation}
      position={props.position}
      publicActions={props.publicActions}
      completedReplay={props.completedReplay}
      lastAction={props.lastAction}
      orientation={props.orientation}
      interactive={props.interactive}
      sound={props.sound}
      syncKey={props.syncKey}
      onAction={props.onAction}
      testId={props.testId}
      setup={props.setup}
      hand={props.hand}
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
