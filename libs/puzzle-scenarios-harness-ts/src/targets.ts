import { advanceAttemptHistory } from '@libs/game-puzzle-shared-ts/attempt-history';
import { decodeAttemptHistory } from '@libs/game-puzzle-shared-ts/attempt-types';
import { chosen } from '@libs/game-scenarios-harness-ts/draws';
import { GAME_DEFINITIONS } from '@libs/games-shared-ts/game-plugins';
import { GAME_PUZZLE_PACKS } from '@libs/games-shared-ts/game-puzzle-packs';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { replayPuzzleEvidence } from '@pkgs/turn-game-shared-ts/puzzle-content';
import type { AttemptDesk, Puzzle, PuzzleGame, PuzzleGuide } from './attempt';
import { attemptTarget } from './attempt-target';
import { chessPuzzleTarget, SHIPPED_JUDGE } from './chess-judge';
import { NUMBERLINK_GUIDE } from './numberlink-guide';
import {
  numberlinkSolverTarget,
  SHIPPED_THREAD_SOLVERS,
} from './numberlink-solvers';
import { SOKOBAN_GUIDE } from './sokoban-guide';
import { SHIPPED_SOLVERS, sokobanSolverTarget } from './sokoban-solvers';
import { WORD_TILES_GUIDE } from './word-tiles-guide';

const GUIDES: Readonly<Record<string, PuzzleGuide>> = {
  numberlink: NUMBERLINK_GUIDE,
  sokoban: SOKOBAN_GUIDE,
  'word-tiles': WORD_TILES_GUIDE,
};

export const SHIPPED_DESK: AttemptDesk = {
  advance: advanceAttemptHistory,
  reopen: decodeAttemptHistory,
  replay: replayPuzzleEvidence,
};

export function plainGuide(puzzles: readonly Puzzle[]): PuzzleGuide {
  const actions = puzzles.flatMap(({ witness }) => witness);
  return { stray: (_puzzle, _state, pick) => chosen(actions, pick) };
}

async function enrolled(
  id: string,
  content: PuzzleContent
): Promise<PuzzleGame> {
  const packs =
    GAME_PUZZLE_PACKS.find(({ gameId }) => gameId === id)?.packs ??
    content.starterPacks ??
    [];
  const puzzles = packs.flatMap((pack) => pack.puzzles);
  if (puzzles.every(({ witness }) => witness.length === 0))
    throw new Error(
      `${id} offers puzzles but bundles none with a solution: list its packs in game-puzzle-packs.ts`
    );
  await content.prepare?.();
  return {
    id,
    content,
    puzzles,
    guide: GUIDES[id] ?? plainGuide(puzzles),
    desk: SHIPPED_DESK,
  };
}

export const PUZZLE_GAMES: readonly PuzzleGame[] = await Promise.all(
  GAME_DEFINITIONS.flatMap((game) =>
    'puzzleContent' in game ? [enrolled(game.id, game.puzzleContent)] : []
  )
);

export const PUZZLE_TARGETS: readonly ScenarioTarget[] = [
  ...PUZZLE_GAMES.map((game) => attemptTarget(game)),
  sokobanSolverTarget(SHIPPED_SOLVERS),
  numberlinkSolverTarget(SHIPPED_THREAD_SOLVERS),
  chessPuzzleTarget(SHIPPED_JUDGE),
];
