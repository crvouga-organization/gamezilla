import { createAccountPrivacyServer } from '@libs/account-privacy-server-ts/sub-server';
import { accountPrivacyGuard } from '@libs/account-privacy-shared-ts/account-privacy-guard';
import { AUTH_SERVER } from '@libs/auth-server-ts/sub-server';
import { AUTH_PRIVACY } from '@libs/auth-shared-ts/account-privacy';
import { createBillingServer } from '@libs/billing-server-ts/sub-server';
import { BILLING_PRIVACY } from '@libs/billing-shared-ts/account-privacy';
import { FRIENDS_SERVER } from '@libs/friends-server-ts/sub-server';
import { FRIENDS_PRIVACY } from '@libs/friends-shared-ts/account-privacy';
import { FRIENDS_BLOCK_RELATION } from '@libs/friends-shared-ts/block-relation';
import { PUZZLE_PRIVACY } from '@libs/game-puzzle-shared-ts/puzzle-account-privacy';
import { GAME_SESSION_PRIVACY } from '@libs/game-session-sub-shared-ts/account-privacy';
import { NOTIFICATIONS_SERVER } from '@libs/notifications-server-ts/sub-server';
import { NOTIFICATIONS_PRIVACY } from '@libs/notifications-shared-ts/account-privacy';
import { createObservatoryServer } from '@libs/observatory-server-ts/observatory-server';
import { createLiveReportingServer } from '@libs/observatory-server-ts/sub-server';
import { OBSERVATORY_PRIVACY } from '@libs/observatory-shared-ts/account-privacy';
import { PERMISSIONS_PRIVACY } from '@libs/permissions-shared-ts/account-privacy';
import { PROFILE_PRIVACY } from '@libs/profile-shared-ts/profile-privacy';
import { createSpacesServer } from '@libs/spaces-server-ts/sub-server';
import { SPACES_PRIVACY } from '@libs/spaces-shared-ts/account-privacy';
import type { AccountPrivacyContribution } from '@libs/sub-shared-ts/account-privacy';
import type { ComposedSubs } from '@libs/sub-shared-ts/compose';
import type { SubServer } from '@libs/sub-shared-ts/server';
import { SYNTHETIC_POPULATION_ADMIN_SERVER } from '@libs/synthetic-population-server-ts/admin-server';
import { syntheticPopulationForObservatory } from '@libs/synthetic-population-server-ts/observatory-port';
import { SYNTHETIC_POPULATION_SERVER } from '@libs/synthetic-population-server-ts/sub-server';
import type { MembershipProviders } from '@pkgs/billing-root-shared-ts/providers';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';

export type AppSubServerDeps = {
  readonly rooms: RoomServicePort;
  readonly billing: MembershipProviders | null;
  readonly externalReads?: Parameters<typeof createBillingServer>[1];
};

export const APP_ACCOUNT_PRIVACY: readonly AccountPrivacyContribution[] = [
  AUTH_PRIVACY,
  PROFILE_PRIVACY,
  SPACES_PRIVACY,
  FRIENDS_PRIVACY,
  NOTIFICATIONS_PRIVACY,
  PUZZLE_PRIVACY,
  GAME_SESSION_PRIVACY,
  BILLING_PRIVACY,
  PERMISSIONS_PRIVACY,
  OBSERVATORY_PRIVACY,
];

export function productServerApp<T extends ComposedSubs>(boot: T): T {
  return {
    ...boot,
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
      createAccountPrivacyServer(APP_ACCOUNT_PRIVACY, deps.rooms),
      createSpacesServer(deps.rooms, FRIENDS_BLOCK_RELATION),
    ],
    afterGames: [
      FRIENDS_SERVER,
      NOTIFICATIONS_SERVER,
      SYNTHETIC_POPULATION_SERVER,
      createLiveReportingServer(syntheticPopulationForObservatory),
      createObservatoryServer(syntheticPopulationForObservatory),
      SYNTHETIC_POPULATION_ADMIN_SERVER,
      createBillingServer(deps.billing, deps.externalReads),
    ],
  };
}
