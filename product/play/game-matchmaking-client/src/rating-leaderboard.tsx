import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans } from '@platform/lingui-solid-client/macro';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { queryRegion } from '@platform/sync-engine-snapshots-client/query-region';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { ratingLeaderboard } from '@product/game-matchmaking-shared/profile-match-queries';
import { ratingPoolChoices } from '@product/game-matchmaking-shared/profile-match-standings';
import {
  DEFAULT_TIME_CONTROL,
  timeControlOf,
} from '@product/game-matchmaking-shared/time-control';
import { useModeration } from '@product/moderation-client/moderation-context';
import { usernameText } from '@product/moderation-shared/display';
import { useEnsureGamesLoaded } from '@product/spaces-client/game-registry-source';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { ProfileLeaderboardsView } from './profile-leaderboards-view';
import { RatingLeaderboardView } from './rating-leaderboard-view';
import { SpeedName } from './speed-name';
import { useProfileMatchGame } from './use-profile-match-game';

function useRatingOptions() {
  const games = useTurnGames();
  const ensureGamesLoaded = useEnsureGamesLoaded();
  createSteadyEffect(
    () => games.games.length === 0,
    (empty) => {
      if (empty) ensureGamesLoaded();
    }
  );
  const describe = useProfileMatchGame();
  return createMemo(() => {
    const choices = ratingPoolChoices(games);
    const initial = timeControlOf(DEFAULT_TIME_CONTROL)?.speed;
    const first = choices.findIndex((choice) => choice.pool === initial);
    if (first > 0) choices.unshift(...choices.splice(first, 1));
    return choices.map(({ gameId, pool, kind }) => ({
      value: pool,
      label: (
        <>
          {describe(gameId).name}
          <Show when={kind !== 'game'}>
            {' · '}
            <Show
              when={kind === 'puzzles'}
              fallback={<SpeedName speed={kind} />}
            >
              <Trans>Puzzles</Trans>
            </Show>
          </Show>
        </>
      ),
    }));
  });
}

export function OwnerLeaderboards(props: { readonly wins: JSX.Element }) {
  const options = useRatingOptions();
  const engine = useSyncEngine();
  const router = useRouter();
  const moderation = useModeration();
  return (
    <ProfileLeaderboardsView
      hasRatings={options().length > 0}
      wins={props.wins}
      rating={
        <RatingLeaderboardView
          options={options()}
          read={(filter) => {
            const board = createQuery(ratingLeaderboard, filter);
            return createMemo(() => {
              const state = board();
              if (
                'sync' in state &&
                (state.sync.kind === 'refreshing' ||
                  state.sync.kind === 'retrying')
              ) {
                return { kind: 'reading' } as const;
              }
              return queryRegion(state, (data) => ({
                ...data,
                entries: data.entries.map((row) => ({
                  ...row,
                  name: usernameText(moderation(), row.name, row.person),
                })),
              }));
            });
          }}
          onRetry={() => engine.refreshQueries()}
          onPrivacy={() => router.push('/profile/social-privacy')}
        />
      }
    />
  );
}
