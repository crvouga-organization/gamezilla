import { Trans } from '@platform/lingui-solid-client/macro';
import { ChessAppearancePreview } from '@product/chess-board-client/match';
import {
  chessAnimation,
  chessAutoQueen,
  chessCoordinates,
  chessLastMove,
  chessLegalMoves,
} from '@product/chess-puzzle-client/chess-board-preferences';
import {
  chessBoardTheme,
  chessCoordinatePlacement,
  chessPieceSet,
  chessPremoves,
} from '@product/chess-puzzle-client/chess-board-style-preferences';
import { preferencesGroup } from '@product/game-menu-client/game-preferences';
import type { GameSettings } from '@product/game-menu-client/game-settings';

export function ChessSettingsPreview(props: {
  read: (name: string) => string;
}) {
  return (
    <ChessAppearancePreview
      choices={{
        boardTheme: props.read(chessBoardTheme.name),
        pieceSet: props.read(chessPieceSet.name),
      }}
    />
  );
}

export const chessSettings: GameSettings = {
  caption: () => <Trans>Board themes, pieces, premoves and animation</Trans>,
  subtitle: () => (
    <Trans>
      Board theme, piece style, premoves and highlights follow your account when
      signed in. Other chess settings stay on this device.
    </Trans>
  ),
  rows: [
    {
      key: 'board',
      title: () => <Trans>Board</Trans>,
      caption: () => (
        <Trans>Theme, piece style, coordinates and highlights</Trans>
      ),
      opens: preferencesGroup([
        {
          ...chessBoardTheme,
          preview: (read) => <ChessSettingsPreview read={read} />,
        },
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
