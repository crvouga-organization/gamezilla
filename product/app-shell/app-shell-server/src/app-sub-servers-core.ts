import type { SubscriptionProviders } from '@platform/payments-shared/providers';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type {
  QueryContract,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import { createAccountPrivacyServer } from '@product/account-privacy-server/sub-server';
import { accountPrivacyGuard } from '@product/account-privacy-shared/account-privacy-guard';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';
import type { ComposedSubs } from '@product/app-module-shared/compose';
import type { SubServer } from '@product/app-module-shared/server';
import { loadBootGamePlugins } from '@product/app-shell-shared/boot-game-plugins';
import { AUTH_SERVER } from '@product/auth-server/sub-server';
import { AUTH_PRIVACY } from '@product/auth-shared/account-privacy';
import { createBillingServer } from '@product/billing-server/sub-server';
import { BILLING_PRIVACY } from '@product/billing-shared/account-privacy';
import { FEEDBACK_PRIVACY } from '@product/feedback-shared/account-privacy';
import { FRIENDS_SERVER } from '@product/friends-server/sub-server';
import { FRIENDS_PRIVACY } from '@product/friends-shared/account-privacy';
import { FRIENDS_BLOCK_RELATION } from '@product/friends-shared/block-relation';
import { multiplayerSpaceQuery } from '@product/game-matchmaking-shared/multiplayer-space-query';
import { PUZZLE_PRIVACY } from '@product/game-puzzle-shared/puzzle-account-privacy';
import { gameSessionPrivacy } from '@product/game-session-app-module-shared/account-privacy';
import { registerChessHistoryCodecLoader } from '@product/match-history-shared/match-history-codec-registry';
import { createNotificationsServer } from '@product/notifications-server/sub-server';
import { NOTIFICATIONS_PRIVACY } from '@product/notifications-shared/account-privacy';
import { createObservatoryServer } from '@product/observatory-server/observatory-server';
import { createLiveReportingServer } from '@product/observatory-server/sub-server';
import { OBSERVATORY_PRIVACY } from '@product/observatory-shared/account-privacy';
import { accessRulePreviewRunner } from '@product/permissions-server/access-rule-preview';
import { PERMISSIONS_PRIVACY } from '@product/permissions-shared/account-privacy';
import { PROFILE_PRIVACY } from '@product/profile-shared/profile-privacy';
import {
  createSpacesKeptRoomStore,
  createSpacesServer,
  prefetchSpaceMemberships,
  serverSpaceByLink,
} from '@product/spaces-server/sub-server';
import { SPACES_PRIVACY } from '@product/spaces-shared/account-privacy';
import { prefetchSpaceTopicIds } from './pubsub-space-ids';
import {
  serverPuzzleContentAttemptsOwned,
  serverPuzzleContentOwned,
  serverPuzzleContentPackProgress,
} from './puzzle-server-queries';

export type AppSubServerDeps = {
  readonly rooms: RoomServicePort;
  readonly billing: SubscriptionProviders | null;
  readonly externalReads?: Parameters<typeof createBillingServer>[1];
  readonly push?: Parameters<typeof createNotificationsServer>[0] | undefined;
};

const loadChessHistoryCodecLazy = () =>
  loadBootGamePlugins().then((loaded) => loaded.loadChessHistoryCodec());

export const APP_ACCOUNT_PRIVACY: readonly AccountPrivacyContribution[] = [
  AUTH_PRIVACY,
  PROFILE_PRIVACY,
  SPACES_PRIVACY,
  FRIENDS_PRIVACY,
  NOTIFICATIONS_PRIVACY,
  PUZZLE_PRIVACY,
  gameSessionPrivacy(
    () => loadBootGamePlugins().then((loaded) => loaded.turnGames),
    {
      loadChessCodec: loadChessHistoryCodecLazy,
    }
  ),
  BILLING_PRIVACY,
  PERMISSIONS_PRIVACY,
  OBSERVATORY_PRIVACY,
  FEEDBACK_PRIVACY,
];

function withServerQueryOptimizations(queries: QueryRegistry): QueryRegistry {
  const next: Record<string, QueryContract> = { ...queries };
  if ('puzzleContentOwned' in next) {
    next['puzzleContentOwned'] = serverPuzzleContentOwned;
  }
  if ('puzzleContentAttemptsOwned' in next) {
    next['puzzleContentAttemptsOwned'] = serverPuzzleContentAttemptsOwned;
  }
  if ('puzzleContentPackProgress' in next) {
    next['puzzleContentPackProgress'] = serverPuzzleContentPackProgress;
  }
  if ('spaceByLink' in next) {
    next['spaceByLink'] = serverSpaceByLink;
  }
  if ('chessMultiplayerSpace' in next) {
    const spaceQuery: typeof multiplayerSpaceQuery = {
      ...multiplayerSpaceQuery,
      prefetch: (db, requests) =>
        prefetchSpaceMemberships(
          db,
          requests.map((entry) => entry.spaceId)
        ),
    };
    next['chessMultiplayerSpace'] = spaceQuery;
  }
  return next;
}

export function productServerApp<T extends ComposedSubs>(boot: T): T {
  registerChessHistoryCodecLoader(loadChessHistoryCodecLazy);
  return {
    ...boot,
    queries: withServerQueryOptimizations(boot.queries),
    accountPrivacy: APP_ACCOUNT_PRIVACY,
    authorizeMutation: accountPrivacyGuard(APP_ACCOUNT_PRIVACY),
  };
}

export type AppSubServerCore = {
  readonly beforeGames: readonly SubServer[];
  readonly afterGames: readonly SubServer[];
};

export function appSubServerCore(deps: AppSubServerDeps): AppSubServerCore {
  return {
    beforeGames: [
      AUTH_SERVER,
      createAccountPrivacyServer(
        APP_ACCOUNT_PRIVACY,
        deps.rooms,
        'automatic',
        createSpacesKeptRoomStore
      ),
      {
        ...createSpacesServer(deps.rooms, FRIENDS_BLOCK_RELATION),
        prefetchPubsubTopics: prefetchSpaceTopicIds,
      },
    ],
    afterGames: [
      FRIENDS_SERVER,
      { name: 'permissions', queryRunners: [accessRulePreviewRunner] },
      createNotificationsServer(deps.push ?? null),
      createLiveReportingServer(),
      createObservatoryServer(),
      createBillingServer(deps.billing, deps.externalReads),
    ],
  };
}
