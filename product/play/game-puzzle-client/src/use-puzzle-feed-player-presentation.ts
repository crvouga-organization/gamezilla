import type { PuzzlePlayStatus } from '@product/game-puzzle-shared/play-attr';
import { PuzzleResultAttr } from '@product/game-puzzle-shared/play-result';
import { puzzleStatusKindFromState } from '@product/game-puzzle-shared/status-kind';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { type Accessor, createMemo } from 'solid-js';
import type { PuzzleAttempt, PuzzleCompanionLine } from './puzzle-feed-client';
import { usePuzzleGame } from './puzzle-feed-game-context';

export function usePuzzleStatusKind(
  status: Accessor<PuzzlePlayStatus | 'loading'>
) {
  const outcome = useSpaceRoomSelector(PuzzleResultAttr.outcome.from);
  return createMemo(() =>
    status() === 'solved' && outcome() === 'failed'
      ? 'failed'
      : puzzleStatusKindFromState({ status: status() })
  );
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
