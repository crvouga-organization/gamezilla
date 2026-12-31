import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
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
  moveConfirmationPreference,
  preferencesGroup,
} from '@product/game-menu-client/game-preferences';
import type { GameSettings } from '@product/game-menu-client/game-settings';

export const confirmChessMoves = moveConfirmationPreference('chess', {
  title: () => t`Confirm moves`,
  caption: () =>
    t`Slow games include classical and daily games. Your clock keeps running until you confirm.`,
  options: [
    { key: 'slow', label: () => t`Slow only` },
    { key: 'always', label: () => t`Always` },
    { key: 'never', label: () => t`Never` },
  ],
});

export const chessSettings: GameSettings = {
  caption: () => <Trans>Board, confirmation, premoves and promotion</Trans>,
  subtitle: () => (
    <Trans>
      Move confirmation syncs across your devices. Other settings apply on this
      device.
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
