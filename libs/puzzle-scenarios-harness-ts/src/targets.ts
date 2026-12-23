import { CONTENT_TARGET } from '@libs/game-puzzle-harness-ts/content-system';
import { advanceAttemptHistory } from '@libs/game-puzzle-shared-ts/attempt-history';
import { decodeAttemptHistory } from '@libs/game-puzzle-shared-ts/attempt-types';
import { chosen } from '@libs/game-scenarios-harness-ts/draws';
import { GAME_DEFINITIONS } from '@libs/games-shared-ts/game-plugins';
import { GAME_PUZZLE_PACKS } from '@libs/games-shared-ts/game-puzzle-packs';
import { NUMBERLINK_CATALOG_TARGET } from '@libs/numberlink-harness-ts/numberlink-catalog';
import { NUMBERLINK_TARGET } from '@libs/numberlink-harness-ts/numberlink-system';
import { NUMBERLINK_GUIDE } from '@libs/puzzle-models-harness-ts/numberlink-guide';
import {
  numberlinkSolverTarget,
  SHIPPED_THREAD_SOLVERS,
} from '@libs/puzzle-models-harness-ts/numberlink-solvers';
import { SOKOBAN_GUIDE } from '@libs/puzzle-models-harness-ts/sokoban-guide';
import {
  SHIPPED_SOLVERS,
  sokobanSolverTarget,
} from '@libs/puzzle-models-harness-ts/sokoban-solvers';
import type {
  Puzzle,
  PuzzleGuide,
} from '@libs/puzzle-models-harness-ts/umpire';
import { WORD_TILES_GUIDE } from '@libs/puzzle-models-harness-ts/word-tiles-guide';
import { SOKOBAN_TARGET } from '@libs/sokoban-harness-ts/sokoban-system';
import { WORD_TILES_TABLE_TARGET } from '@libs/word-tiles-harness-ts/word-tiles-system';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { replayPuzzleEvidence } from '@pkgs/turn-game-shared-ts/puzzle-content';
import type { AttemptDesk, PuzzleGame } from './attempt';
import { attemptTarget } from './attempt-target';
import { chessPuzzleTarget, SHIPPED_JUDGE } from './chess-judge';

const GUIDES: Readonly<Record<string, PuzzleGuide>> = {
  numberlink: NUMBERLINK_GUIDE,
  sokoban: SOKOBAN_GUIDE,
  'word-tiles': WORD_TILES_GUIDE,
};

const SHIPPED_DESK: AttemptDesk = {
  advance: advanceAttemptHistory,
  reopen: decodeAttemptHistory,
  replay: replayPuzzleEvidence,
};

function plainGuide(puzzles: readonly Puzzle[]): PuzzleGuide {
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

export const RULES_TARGETS: readonly ScenarioTarget[] = [
  ...PUZZLE_GAMES.map((game) => attemptTarget(game)),
  sokobanSolverTarget(SHIPPED_SOLVERS),
  numberlinkSolverTarget(SHIPPED_THREAD_SOLVERS),
  chessPuzzleTarget(SHIPPED_JUDGE),
  NUMBERLINK_TARGET,
  WORD_TILES_TABLE_TARGET,
];

export const WORKSPACE_TARGETS: readonly ScenarioTarget[] = [
  CONTENT_TARGET,
  SOKOBAN_TARGET,
  NUMBERLINK_CATALOG_TARGET,
];

export const PUZZLE_TARGETS: readonly ScenarioTarget[] = [
  ...RULES_TARGETS,
  ...WORKSPACE_TARGETS,
];
