import { defineContext } from '@pkgs/solid-context-client-ts/define-context';

import type { PuzzleStatsPlace } from './puzzle-stats-places';

export type PuzzleStatsReturn = {
  place: PuzzleStatsPlace | null;
};

export const PuzzleStatsReturnContext =
  defineContext<PuzzleStatsReturn>('PuzzleStatsReturn');
