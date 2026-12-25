import {
  GameSessionHandsAttr,
  ownGameSessionHand,
} from '@product/game-session-shared/game-session-hands';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { type Accessor, createMemo } from 'solid-js';

export function useGameSessionHand(
  current: Accessor<GameSession | null>,
  myId: Accessor<string>
): Accessor<string | null> {
  const hands = useSpaceRoomSelector(GameSessionHandsAttr.from);
  return createMemo((): string | null => {
    const game = current();
    return game === null
      ? null
      : ownGameSessionHand(GameSessionHandsAttr(hands()), game, myId());
  });
}
