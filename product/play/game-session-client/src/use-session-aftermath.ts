import { competitiveGame } from '@product/game-session-shared/competition-results';
import {
  type GameSessionRematchStanding,
  gameSessionRematchStanding,
} from '@product/game-session-shared/game-session-rematch';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { gameSessionEarlyEnd } from '@product/game-session-shared/game-session-withdrawal';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo } from 'solid-js';
import { tournamentAward } from './tournament-award';
import { useRivalry } from './use-rivalry';

type RematchStanding = Accessor<GameSessionRematchStanding | null>;

export type SessionAftermath = ReturnType<typeof useSessionAftermath>;

export function useSessionAftermath(
  game: Accessor<GameSession | null>,
  myId: Accessor<string>,
  following: Accessor<boolean>
) {
  const rules = useTurnGames();
  const standing = useSpaceRoomSelector((state) =>
    gameSessionRematchStanding(state, following() ? null : game(), myId())
  );
  const award = useSpaceRoomSelector((state) =>
    following()
      ? null
      : tournamentAward(state, game(), myId(), (fen) =>
          competitiveGame(rules, fen)
        )
  );
  const rematch: RematchStanding = createMemo(() => {
    const current = standing();
    return current.state === 'none' ? null : current;
  });
  return {
    rematch,
    earlyEnd: useSpaceRoomSelector((state) =>
      gameSessionEarlyEnd(state, game())
    ),
    award,
    rivalry: useRivalry(game, myId),
  };
}
