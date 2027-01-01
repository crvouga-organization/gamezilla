import { t } from '@lingui/core/macro';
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
import {
  gamePreferences,
  preferencesGroup,
} from '@product/game-menu-client/game-preferences';
import type { GameSettings } from '@product/game-menu-client/game-settings';

/** Preview how board colors and piece styles look together. */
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

export const confirmChessMoves = gamePreferences('chess').choice(
  'confirm-moves',
  {
    boardAppearance: 'confirmation',
    default: 'slow',
    title: () => t`Confirm moves`,
    caption: () =>
      t`Slow games include classical and daily games. Your clock keeps running until you confirm.`,
    options: [
      { key: 'slow', label: () => t`Slow only` },
      { key: 'always', label: () => t`Always` },
      { key: 'never', label: () => t`Never` },
    ],
  }
);

export const chessSettings: GameSettings = {
  caption: () => <Trans>Board, pieces, confirmation and promotion</Trans>,
  subtitle: () => (
    <Trans>
      Board theme, pieces, move confirmation, premoves and highlights sync when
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
      caption: () => (
        <Trans>Confirmation, premoves, promotion and animation</Trans>
      ),
      opens: preferencesGroup([
        confirmChessMoves,
        chessPremoves,
        chessAutoQueen,
        chessAnimation,
      ]),
    },
  ],
};
