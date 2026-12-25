import { asKeyword } from '@platform/keyword-shared/keyword';
import { deviceChoices } from '@platform/kv-client/device-choices';
import { jsonKvCodec } from '@platform/kv-shared/kv-state-codec';
import {
  PLAY_STAKES,
  type PlayStakes,
} from '@product/game-matchmaking-shared/match-choice';
import type { Accessor } from 'solid-js';
import type { MultiplayerRatingView } from './multiplayer-ratings';
import type { MultiplayerData } from './use-multiplayer-data';

export const LEARNING_GAMES = 3;

const KEY = asKeyword('chess.multiplayer/chosen-stakes');
type Preferences = Record<string, PlayStakes>;
const isStakes = (value: unknown): value is PlayStakes =>
  PLAY_STAKES.some((stakes) => stakes === value);
const codec = jsonKvCodec<Preferences>(
  KEY,
  (value): value is Preferences =>
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every(isStakes)
);

const usePreferences = deviceChoices(KEY, codec);

export function suggestedStakes(
  ratings: readonly Pick<MultiplayerRatingView, 'games' | 'casualGames'>[]
): PlayStakes {
  const played = ratings.reduce(
    (sum, rating) => sum + rating.games + (rating.casualGames ?? 0),
    0
  );
  return played < LEARNING_GAMES ? 'casual' : 'rated';
}

export function usePreferredStakes(
  data: Pick<MultiplayerData, 'myId' | 'gameId'>,
  ratings: Accessor<readonly MultiplayerRatingView[]>
) {
  const { choices, save, hydrated } = usePreferences();
  const scope = () => JSON.stringify([data.myId(), data.gameId()]);
  const stakes: Accessor<PlayStakes> = () =>
    choices()[scope()] ?? suggestedStakes(ratings());
  const choose = (next: PlayStakes) => {
    if (data.myId()) save(scope(), next);
  };
  return { stakes, choose, hydrated };
}
