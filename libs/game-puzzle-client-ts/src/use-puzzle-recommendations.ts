import { PuzzlePlayAttr } from '@libs/game-puzzle-shared-ts/play-attr';
import type { PuzzleRecommendationEntry } from '@libs/game-puzzle-shared-ts/recommendations';
import { sortedRecommendations } from '@libs/game-puzzle-shared-ts/recommendations';
import { useSpaceRoomSelector } from '@libs/spaces-client-ts/use-space-room-selector';
import { type Accessor, createMemo } from 'solid-js';
import type { PuzzleSuggestion } from './puzzle-client';

export function usePuzzleRecommendations(args: {
  readonly excludeMemberId: Accessor<string | null>;
}): {
  entries: Accessor<readonly PuzzleRecommendationEntry[]>;
  suggestions: Accessor<readonly PuzzleSuggestion[]>;
} {
  const recommendations = useSpaceRoomSelector(
    PuzzlePlayAttr.recommendations.from
  );
  const contributors = createMemo(() => Object.keys(recommendations()));
  const entries = createMemo(() => sortedRecommendations(recommendations()));
  const suggestions = createMemo(() =>
    entries()
      .filter((entry) => entry.by !== args.excludeMemberId())
      .map((entry) => ({
        by: entry.by,
        from: entry.from,
        to: entry.to,
        contributors: contributors(),
      }))
  );
  return {
    entries,
    suggestions,
  };
}
