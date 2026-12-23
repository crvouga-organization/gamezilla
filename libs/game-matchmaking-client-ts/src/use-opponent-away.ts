import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import {
  awayClaimAtMs,
  type MatchPresence,
  opponentAwaySince,
} from '@libs/game-matchmaking-shared-ts/match-presence';
import { createServerTimedValue } from '@libs/game-session-client-ts/server-time';
import type { Accessor } from 'solid-js';
import type { MultiplayerGameView } from './multiplayer-game-view';

export const AWAY_SHOWN_AFTER_MS = 5_000;

export function useOpponentAway(args: {
  readonly game: Accessor<MultiplayerGame | null>;
  readonly myId: Accessor<string>;
  readonly presence: Accessor<MatchPresence>;
  readonly online: Accessor<boolean>;
}): Accessor<MultiplayerGameView['opponent']> {
  const shownAt = (): number | null => {
    const game = args.game();
    if (game === null || !args.online()) return null;
    const since = opponentAwaySince(game, args.myId(), args.presence());
    return since === null ? null : since + AWAY_SHOWN_AFTER_MS;
  };
  const claimAt = (): number | null => {
    const game = args.game();
    return game === null || !args.online()
      ? null
      : awayClaimAtMs(game, args.myId(), args.presence());
  };
  return createServerTimedValue(
    (now): MultiplayerGameView['opponent'] => {
      const claim = claimAt();
      if (claim !== null && now >= claim) return 'claimable';
      const shown = shownAt();
      return shown !== null && now >= shown ? 'away' : 'here';
    },
    (value, now) => {
      if (value === 'claimable') return null;
      const next = [shownAt(), claimAt()].filter(
        (at): at is number => at !== null && at > now
      );
      return next.length === 0 ? null : Math.min(...next);
    }
  );
}
