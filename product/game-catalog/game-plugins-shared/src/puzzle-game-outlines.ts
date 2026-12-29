import type { DailyPuzzles } from '@platform/turn-game-shared/daily-puzzles';
import type { PuzzleSource } from '@platform/turn-game-shared/puzzle-modes';
import { chessDaily } from '@product/chess-puzzle-shared/chess-daily-puzzles';
import { numberlinkDaily } from '@product/numberlink-shared/numberlink-daily';
import { sokobanDaily } from '@product/sokoban-shared/sokoban-starter-pack';
import { wordTilesDaily } from '@product/word-tiles-shared/word-tiles-daily';
import type { PuzzlePackGameId } from './game-puzzle-packs';

type PuzzleGameOutlines = {
  readonly linked: readonly {
    readonly id: string;
    readonly namespace: string;
  }[];
  readonly daily: readonly {
    readonly id: string;
    readonly source: PuzzleSource;
    readonly daily: DailyPuzzles;
  }[];
};

const PACK_SCHEDULES: Readonly<Record<PuzzlePackGameId, DailyPuzzles>> = {
  numberlink: numberlinkDaily,
  sokoban: sokobanDaily,
  'word-tiles': wordTilesDaily,
};

export const PUZZLE_GAME_OUTLINES: PuzzleGameOutlines = {
  linked: [{ id: 'chess', namespace: '' }],
  daily: [
    { id: 'chess', source: 'puzzle-feed', daily: chessDaily },
    ...Object.entries(PACK_SCHEDULES).map(([id, daily]) => ({
      id,
      source: 'puzzle-packs' as const,
      daily,
    })),
  ],
};
