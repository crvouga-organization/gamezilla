import { opponentSearchRange } from '@libs/game-matchmaking-search-shared-ts/search-config';
import { stakesOf } from '@libs/game-matchmaking-shared-ts/game-state';
import { matchChoiceOf } from '@libs/game-matchmaking-shared-ts/match-choice';
import {
  formatMultiplayerRating,
  NEW_MULTIPLAYER_RATING,
} from '@libs/game-matchmaking-shared-ts/multiplayer-rating';
import { timeControlOf } from '@libs/game-matchmaking-shared-ts/time-control';
import { createTimedValue } from '@pkgs/clock-client-ts/solid';
import {
  useGamePresentation,
  useTurnGames,
} from '@pkgs/turn-game-client-ts/turn-games-context';
import { gameSides } from '@pkgs/turn-game-shared-ts/game-rules';
import { type Accessor, createMemo } from 'solid-js';
import type { MultiplayerSearchView } from './multiplayer-waiting';
import { timeControlText } from './time-control-name';
import type {
  MultiplayerRatingRow,
  MultiplayerSearchRow,
} from './use-multiplayer-data';
import { useOfflineSince } from './use-offline-since';

function ratingForSearch(
  timeControl: string | null,
  ratings: readonly MultiplayerRatingRow[] | undefined
): string | undefined {
  if (ratings === undefined) return undefined;
  const choice = matchChoiceOf(timeControl);
  if (choice === null) return undefined;
  const found = ratings.find(
    (candidate) => candidate.speed === choice.ratingPool
  );
  return formatMultiplayerRating(
    found === undefined
      ? NEW_MULTIPLAYER_RATING
      : { ...NEW_MULTIPLAYER_RATING, rating: found.rating, games: found.games }
  );
}

export function useMultiplayerSearch(
  search: Accessor<MultiplayerSearchRow | null>,
  ratings?: Accessor<readonly MultiplayerRatingRow[]>,
  seeksForSpace?: Accessor<boolean>
): Accessor<MultiplayerSearchView | null> {
  const offlineSince = useOfflineSince();
  const rules = useTurnGames();
  const presentation = useGamePresentation();
  const waiting = () => {
    const row = search();
    return row?.standing === 'waiting' ? row : null;
  };
  const joinedAt = () => waiting()?.joined_at_ms ?? null;
  const seconds = createTimedValue(
    (now) => {
      const at = offlineSince() ?? now;
      return Math.max(0, Math.floor((at - (joinedAt() ?? at)) / 1000));
    },
    (value) => {
      const start = joinedAt();
      return offlineSince() === null && start !== null
        ? start + (value + 1) * 1000
        : null;
    }
  );
  return createMemo(() => {
    const row = waiting();
    if (row === null) return null;
    const game = rules.forControl(row.time_control ?? '');
    const shown = presentation(game.initial());
    const waited = seconds();
    return {
      watching: seeksForSpace?.() === false,
      players: gameSides(game).length,
      gameName: shown.name(),
      gameId: game.id,
      goal: shown.goal?.(),
      timeControl:
        timeControlOf(row.time_control) === null
          ? null
          : timeControlText(row.time_control),
      stakes: stakesOf(row),
      seconds: waited,
      rating: ratingForSearch(row.time_control, ratings?.()),
      range: opponentSearchRange(waited),
    };
  });
}
