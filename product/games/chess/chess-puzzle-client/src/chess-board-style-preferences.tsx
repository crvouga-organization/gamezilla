import { t } from '@lingui/core/macro';
import { ChessAppearancePreview } from '@product/chess-board-client/match';
import { gamePreferences } from '@product/game-menu-client/game-preferences';

const chess = gamePreferences('chess');

export const chessBoardTheme = chess.choice('board-theme', {
  boardAppearance: 'theme',
  preview: (read) => (
    <ChessAppearancePreview
      choices={{ boardTheme: read('board-theme'), pieceSet: read('piece-set') }}
    />
  ),
  title: () => t`Board theme`,
  caption: () => t`The square colors used on your chessboard.`,
  default: 'default',
  options: [
    { key: 'default', label: () => t`Maple` },
    { key: 'emerald', label: () => t`Orchard` },
    { key: 'walnut', label: () => t`Biscuit` },
    { key: 'ocean', label: () => t`Harbor` },
  ],
});

export const chessPieceSet = chess.choice('piece-set', {
  boardAppearance: 'pieces',
  title: () => t`Piece style`,
  caption: () => t`The visual style of the chess pieces.`,
  default: 'carved',
  options: [
    { key: 'carved', label: () => t`Carved` },
    { key: 'neo', label: () => t`Neo` },
    { key: 'classic', label: () => t`Classic` },
    { key: 'high-contrast', label: () => t`High contrast` },
  ],
});

export const chessCoordinatePlacement = chess.choice('coordinate-placement', {
  title: () => t`Coordinate placement`,
  caption: () => t`Place rank and file labels inside squares or on the frame.`,
  default: 'inside',
  options: [
    { key: 'inside', label: () => t`Inside squares` },
    { key: 'outside-start', label: () => t`Outside left` },
    { key: 'outside-end', label: () => t`Outside right` },
  ],
});

export const chessPremoves = chess.toggle('premoves', {
  title: () => t`Premoves`,
  caption: () =>
    t`Queue your next move while waiting for your opponent to play.`,
  default: true,
});
