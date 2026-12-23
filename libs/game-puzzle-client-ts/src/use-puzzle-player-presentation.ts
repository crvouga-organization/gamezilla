import type { PuzzlePlayStatus } from '@libs/game-puzzle-shared-ts/play-attr';
import { puzzleStatusKindFromState } from '@libs/game-puzzle-shared-ts/status-kind';
import { type Accessor, createMemo } from 'solid-js';
import type { PuzzleAttempt, PuzzleCompanionLine } from './puzzle-client';
import { usePuzzleGame } from './puzzle-game-context';

export function usePuzzleStatusKind(
  status: Accessor<PuzzlePlayStatus | 'loading'>
) {
  return createMemo(() => puzzleStatusKindFromState({ status: status() }));
}

export function usePuzzleCompanion(
  attempt: PuzzleAttempt,
  idea: Accessor<string | null>
): Accessor<PuzzleCompanionLine | null> {
  const { client } = usePuzzleGame();
  return createMemo(() => {
    const line = client.companion?.(attempt) ?? null;
    const text = idea();
    if (line === null || text === null) return line;
    return {
      ...line,
      kind: 'idea',
      mood: 'curious',
      positionKey: `${line.positionKey}|idea`,
      text,
    };
  });
}
