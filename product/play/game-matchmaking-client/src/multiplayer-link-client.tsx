import {
  deferredComponent,
  deferredModule,
} from '@platform/async-client/deferred-component';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import {
  useLocalSearchParams,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { useLocalDbReady } from '@product/app-env-client/local-db-ready-context';
import { defineSubClient } from '@product/app-module-client/client';
import { GamePicture } from '@product/collab-ui-client/game-picture';
import { MULTIPLAYER_LINK_ROUTE } from '@product/game-matchmaking-shared/multiplayer-link';
import { ProfileScreenSlotsProvider } from '@product/profile-client/profile-screen-slots';
import { SpaceOfferProvider } from '@product/spaces-client/space-offer-context';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  HeadToHeadPending,
  HeadToHeadSection,
  MatchActivityFallback,
  MatchLeaderboardFallback,
} from './profile-match-fallbacks';

const MULTIPLAYER_LINK_SCREEN = deferredModule(
  () => import('./multiplayer-link-screen')
);
const MultiplayerLinkScreenView = deferredComponent(
  () => import('./multiplayer-link-screen-view'),
  'MultiplayerLinkScreenView'
);
const PROFILE_MATCH_ACTIVITY = deferredModule(
  () => import('./profile-match-activity')
);
const PROFILE_MATCH_LEADERBOARD = deferredModule(
  () => import('./profile-match-leaderboard')
);
const ReturnToGameInSpace = deferredComponent(
  () => import('./return-to-game-offer'),
  'ReturnToGameInSpace',
  { fallback: () => null }
);
const ACTIVE_GAME = deferredModule(
  () => import('./return-to-active-game-dock')
);
const SearchRecovery = deferredComponent(ACTIVE_GAME.load, 'SearchRecovery', {
  fallback: () => null,
});
const ReturnToActiveGame = deferredComponent(
  ACTIVE_GAME.load,
  'ReturnToActiveGameDock',
  { fallback: () => null }
);

const ProfileHeadToHead = deferredComponent(
  () => import('./profile-head-to-head'),
  'ProfileHeadToHead',
  { fallback: () => <HeadToHeadPending /> }
);

const MultiplayerLinkScreen = deferredComponent(
  MULTIPLAYER_LINK_SCREEN.load,
  'MultiplayerLinkScreen'
);
const MultiplayerResultLink = deferredComponent(
  () => import('./multiplayer-result-link'),
  'MultiplayerResultLink'
);

export type MultiplayerRulesSource = TurnGames | (() => Promise<TurnGames>);

export function UnavailableGameLink(): JSX.Element {
  const router = useRouter();
  const goToSpaces = (): void => router.replace('/');
  return (
    <MultiplayerLinkScreenView
      status="unavailable"
      onRetry={goToSpaces}
      onGoToSpaces={goToSpaces}
    />
  );
}

function RegisteredGameLink(props: { rules: TurnGames }): JSX.Element {
  const params = useLocalSearchParams<{ gameId?: string; result?: string }>();
  const gameId = () => {
    const id = params().gameId;
    return id !== undefined && props.rules.offers(id, 'matchmaking')
      ? id
      : undefined;
  };
  return (
    <Show when={gameId()} keyed fallback={<UnavailableGameLink />}>
      {(id) => (
        <Show
          when={params().result !== undefined}
          fallback={<MultiplayerLinkScreen gameId={id} />}
        >
          <MultiplayerResultLink gameId={id} matchId={params().result ?? ''} />
        </Show>
      )}
    </Show>
  );
}

function createMatchProfileSlots(loadRules: () => Promise<TurnGames>) {
  const ProfileMatchActivity = deferredComponent(
    async () => {
      const [, loaded] = await Promise.all([
        loadRules(),
        PROFILE_MATCH_ACTIVITY.load(),
      ]);
      return loaded;
    },
    'ProfileMatchActivity',
    { fallback: () => <MatchActivityFallback /> }
  );
  const ProfileMatchLeaderboard = deferredComponent(
    async () => {
      const [, loaded] = await Promise.all([
        loadRules(),
        PROFILE_MATCH_LEADERBOARD.load(),
      ]);
      return loaded;
    },
    'ProfileMatchLeaderboard',
    { fallback: () => <MatchLeaderboardFallback /> }
  );
  return {
    matchActivity: (userId?: string) => (
      <ProfileMatchActivity userId={userId} />
    ),
    leaderboard: (userId?: string) => (
      <ProfileMatchLeaderboard userId={userId} />
    ),
    headToHead: (userId: string, name: () => string) => (
      <HeadToHeadSection name={name()}>
        <ProfileHeadToHead userId={userId} />
      </HeadToHeadSection>
    ),
    gameArt: (gameId: string) => <GamePicture game={gameId} />,
  };
}

export function createMultiplayerLinkClient(rules: MultiplayerRulesSource) {
  const loadRules =
    typeof rules === 'function' ? rules : () => Promise.resolve(rules);
  const Route =
    typeof rules === 'function'
      ? deferredComponent(async () => {
          const [loadedRules] = await Promise.all([
            loadRules(),
            MULTIPLAYER_LINK_SCREEN.load(),
          ]);
          return {
            default: () => <RegisteredGameLink rules={loadedRules} />,
          };
        })
      : () => <RegisteredGameLink rules={rules} />;
  const matchProfile = createMatchProfileSlots(loadRules);
  return defineSubClient({
    name: 'multiplayer-link',
    routes: [
      {
        path: MULTIPLAYER_LINK_ROUTE,
        component: Route,
      },
    ],
    chrome: (props) => (
      <SpaceOfferProvider offer={ReturnToGameInSpace}>
        <ProfileScreenSlotsProvider value={matchProfile}>
          {props.children}
        </ProfileScreenSlotsProvider>
      </SpaceOfferProvider>
    ),
    // An offline restart can restore a screen with neither a tab dock nor a space.
    session: (props) => {
      const ready = useLocalDbReady();
      return (
        <>
          <Show when={ready()}>
            <SearchRecovery />
          </Show>
          {props.children}
        </>
      );
    },
    tabsDock: ReturnToActiveGame,
  });
}
