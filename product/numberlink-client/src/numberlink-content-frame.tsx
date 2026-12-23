import type { PuzzleContentFrame } from '@product/game-puzzle-client/puzzle-content-client';
import { t } from '@lingui/core/macro';

export const numberlinkContentFrame: PuzzleContentFrame = {
  stats: {
    connectedPairs: () => t`Pairs`,
    coveredCells: () => t`Cells`,
    fillPercent: () => t`Fill (%)`,
  },
  statTotals: {
    connectedPairs: 'totalPairs',
    coveredCells: 'totalCells',
  },
  figuresPlacement: 'board',
  turnStatus: () => null,
};
