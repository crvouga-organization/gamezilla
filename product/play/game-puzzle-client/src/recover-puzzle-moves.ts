import type { puzzleLineLayout } from '@platform/turn-game-shared/game-puzzle-feed';
import {
  playOutcome,
  sliceCurrentPlay,
} from '@product/game-puzzle-shared/derive';
import type { PuzzleInteractionRow } from '@product/game-puzzle-shared/interaction-entities';
import { lineActions } from '@product/game-puzzle-shared/step';

export type AcceptedMove = { readonly solveIdx: number; readonly uci: string };

export function missingPuzzleMoves(args: {
  readonly puzzleId: string;
  readonly interactions: readonly PuzzleInteractionRow[];
  readonly line: string;
  readonly furthest: number;
  readonly layout: ReturnType<typeof puzzleLineLayout>;
}): AcceptedMove[] {
  const play = sliceCurrentPlay(args.interactions, args.puzzleId);
  if (playOutcome(play)) return [];
  const recorded = play.filter((row) => row.kind === 'moved');
  const actions = lineActions(args.line).slice(0, args.furthest);
  const missing: AcceptedMove[] = [];
  const { start, solverStep } = args.layout;
  for (let i = 0; i < actions.length; i++) {
    if (i < start || (i - start) % solverStep !== 0) continue;
    const uci = actions[i];
    if (!uci) return [];
    const prior = recorded[(i - start) / solverStep];
    if (prior === undefined) missing.push({ solveIdx: i, uci });
    else if (prior.solveIdx !== i || prior.uci !== uci) return [];
  }
  return missing;
}
