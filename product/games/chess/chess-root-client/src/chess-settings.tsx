import {
  chessAnimation,
  chessAutoQueen,
  chessCoordinates,
  chessLastMove,
  chessLegalMoves,
} from '@libs/chess-puzzle-client-ts/chess-board-preferences';
import {
  chessBoardTheme,
  chessCoordinatePlacement,
  chessPieceSet,
  chessPremoves,
} from '@libs/chess-puzzle-client-ts/chess-board-style-preferences';
import { preferencesGroup } from '@libs/game-menu-client-ts/game-preferences';
import type { GameSettings } from '@libs/game-menu-client-ts/game-settings';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';

export const chessSettings: GameSettings = {
  caption: () => <Trans>Board themes, pieces, premoves and animation</Trans>,
  rows: [
    {
      key: 'board',
      title: () => <Trans>Board</Trans>,
      caption: () => (
        <Trans>Theme, piece style, coordinates and highlights</Trans>
      ),
      opens: preferencesGroup([
        chessBoardTheme,
        chessPieceSet,
        chessCoordinates,
        chessCoordinatePlacement,
        chessLastMove,
        chessLegalMoves,
      ]),
    },
    {
      key: 'moves',
      title: () => <Trans>Moves</Trans>,
      caption: () => <Trans>Premoves, promotion and piece animation</Trans>,
      opens: preferencesGroup([chessPremoves, chessAutoQueen, chessAnimation]),
    },
  ],
};
