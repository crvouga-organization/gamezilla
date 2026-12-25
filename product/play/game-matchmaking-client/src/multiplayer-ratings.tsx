import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import {
  isProvisional,
  MULTIPLAYER_SETTLED_GAMES,
} from '@product/game-matchmaking-shared/multiplayer-rating';
import type { MultiplayerRatingPool } from '@product/game-matchmaking-shared/time-control';
import {
  gameSpeed,
  MULTIPLAYER_SPEEDS,
} from '@product/game-matchmaking-shared/time-control';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';

import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, Show } from 'solid-js';
import { SpeedName } from './speed-name';
import type { MultiplayerRatingRow } from './use-multiplayer-data';

export type MultiplayerRatingView = {
  readonly pool: MultiplayerRatingPool | 'game';
  readonly rating: number;
  readonly games: number;
  readonly casualGames?: number | undefined;
};

const NEW_RATING = { rating: 1500, games: 0, casual_games: 0 };

export function useMultiplayerRatings(
  gameId: Accessor<string>,
  rows: Accessor<readonly MultiplayerRatingRow[]>
): Accessor<readonly MultiplayerRatingView[]> {
  const rules = useTurnGames();
  return createMemo(() => {
    const matchmaking = rules.capability(gameId(), 'matchmaking');
    const prefix = matchmaking?.namespace ?? '';
    const pools: readonly (MultiplayerRatingPool | 'game')[] =
      matchmaking?.clockChoices === true ? MULTIPLAYER_SPEEDS : ['game'];
    return pools.map((pool) => {
      const row =
        rows().find(
          (candidate) => candidate.speed === gameSpeed(prefix, pool)
        ) ?? NEW_RATING;
      return {
        pool,
        rating: row.rating,
        games: row.games,
        casualGames: row.casual_games ?? 0,
      };
    });
  });
}

/**
 * A rating as people read it: the number, and beside it the quiet "?" a
 * provisional rating keeps until it settles, so it never reads as an error.
 */
export function MultiplayerRatingFigure(props: {
  readonly rating: MultiplayerRatingView;
}): JSX.Element {
  return (
    <>
      {props.rating.rating}
      <Show when={isProvisional(props.rating)}>
        <Phrase purpose="citation" meaning="inactive">
          ?
        </Phrase>
      </Show>
    </>
  );
}

/** The pool a rating belongs to, in words: a speed, or the game's one rating. */
export function MultiplayerRatingPoolName(props: {
  readonly pool: MultiplayerRatingView['pool'];
}): JSX.Element {
  return (
    <Show
      when={props.pool === 'game'}
      fallback={<SpeedName speed={props.pool} />}
    >
      <Trans>Game rating</Trans>
    </Show>
  );
}

/**
 * How many rated games stand behind a rating and, while it is provisional,
 * how many of the games that settle it are played (`7 of 12 rated games`).
 */
export function MultiplayerRatingGameCount(props: {
  readonly rating: MultiplayerRatingView;
}): JSX.Element {
  return (
    <Phrase
      purpose="citation"
      meaning="inactive"
      testId={`multiplayer-rating-${props.rating.pool}-games`}
    >
      <Show
        when={isProvisional(props.rating)}
        fallback={
          <Plural
            value={props.rating.games}
            one="# rated game"
            other="# rated games"
          />
        }
      >
        <Trans>
          {props.rating.games} of {MULTIPLAYER_SETTLED_GAMES} rated games
        </Trans>
      </Show>
    </Phrase>
  );
}

/**
 * The games behind a rating and, once, what the "?" beside a provisional
 * number means, in plain words.
 */
export function MultiplayerRatingGames(props: {
  readonly rating: MultiplayerRatingView;
}): JSX.Element {
  return (
    <>
      <MultiplayerRatingGameCount rating={props.rating} />
      <Show when={isProvisional(props.rating)}>
        {' · '}
        <Phrase
          purpose="citation"
          testId={`multiplayer-rating-${props.rating.pool}-settles`}
        >
          <Trans>“?” means your rating is still an estimate</Trans>
        </Phrase>
      </Show>
    </>
  );
}

export function anyProvisional(
  ratings: readonly MultiplayerRatingView[]
): boolean {
  return ratings.some((rating) => isProvisional(rating));
}
