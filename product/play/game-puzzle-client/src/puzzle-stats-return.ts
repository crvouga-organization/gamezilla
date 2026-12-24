import { defineContext } from '@platform/solid-context-client/define-context';

import type { PuzzleStatsPlace } from './puzzle-stats-places';

export type PuzzleStatsReturn = {
  place: PuzzleStatsPlace | null;
};

export const PuzzleStatsReturnContext =
  defineContext<PuzzleStatsReturn>('PuzzleStatsReturn');
