import {
  GameSessionCommitmentsAttr,
  ownGameSessionCommitment,
} from '@product/game-session-shared/game-session-commitments';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { type Accessor, createMemo } from 'solid-js';

export function useGameSessionCommitment(
  current: Accessor<GameSession | null>,
  myId: Accessor<string>
): Accessor<string | null> {
  const commitments = useSpaceRoomSelector(GameSessionCommitmentsAttr.from);
  return createMemo((): string | null => {
    const game = current();
    return game === null
      ? null
      : ownGameSessionCommitment(
          GameSessionCommitmentsAttr(commitments()),
          game,
          myId()
        );
  });
}
