import { t } from '@lingui/core/macro';
import type { PuzzlePacksFrame } from '@product/game-puzzle-client/puzzle-packs-client';

export const numberlinkContentFrame: PuzzlePacksFrame = {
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
