import { gamePreferences } from '@libs/game-menu-client-ts/game-preferences';
import { t } from '@lingui/core/macro';

const chess = gamePreferences('chess');

export const chessBoardTheme = chess.choice('board-theme', {
  title: () => t`Board theme`,
  caption: () => t`The square colors used on your chessboard.`,
  default: 'default',
  options: [
    { key: 'default', label: () => t`Paper` },
    { key: 'emerald', label: () => t`Tournament green` },
    { key: 'walnut', label: () => t`Walnut` },
    { key: 'ocean', label: () => t`Ocean` },
  ],
});

export const chessPieceSet = chess.choice('piece-set', {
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
