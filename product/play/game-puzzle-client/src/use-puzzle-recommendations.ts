import { PuzzlePlayAttr } from '@product/game-puzzle-shared/play-attr';
import type { PuzzleRecommendationEntry } from '@product/game-puzzle-shared/recommendations';
import { sortedRecommendations } from '@product/game-puzzle-shared/recommendations';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { type Accessor, createMemo } from 'solid-js';
import type { PuzzleSuggestion } from './puzzle-feed-client';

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
  return {
    entries,
    suggestions: createMemo(() =>
      entries()
        .filter((entry) => entry.by !== args.excludeMemberId())
        .map((entry) => ({
          by: entry.by,
          from: entry.from,
          to: entry.to,
          contributors: contributors(),
        }))
    ),
  };
}
