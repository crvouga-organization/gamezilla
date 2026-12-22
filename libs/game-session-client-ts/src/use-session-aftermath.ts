import { competitiveGame } from '@libs/game-session-shared-ts/competition-results';
import {
  type GameSessionRematchStanding,
  gameSessionRematchStanding,
} from '@libs/game-session-shared-ts/game-session-rematch';
import type { GameSession } from '@libs/game-session-shared-ts/game-session-state';
import { gameSessionEarlyEnd } from '@libs/game-session-shared-ts/game-session-withdrawal';
import { useSpaceRoomSelector } from '@libs/spaces-client-ts/use-space-room-selector';
import { useTurnGames } from '@pkgs/turn-game-client-ts/turn-games-context';
import { type Accessor, createMemo } from 'solid-js';
import { tournamentAward } from './tournament-award';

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
  };
}
