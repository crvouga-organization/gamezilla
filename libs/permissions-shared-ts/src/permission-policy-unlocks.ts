import type { PermissionPolicy } from '@pkgs/permissions-shared-ts/policy';
import type {
  AppLimit,
  AppPermission,
  AppPolicyKey,
} from './permission-catalog';
import { ACTION, LIMIT, PERMISSION } from './permission-catalog';

const SIGN_UP_UNLOCK = {
  requires_account: { titleKey: 'unlock.account.title', ctaTarget: 'signup' },
} as const;

const PRIVACY_UNLOCK = {
  ...SIGN_UP_UNLOCK,
  requires_recent_proof: {
    titleKey: 'unlock.privacy.proof.title',
    bodyKey: 'unlock.privacy.proof.body',
    ctaTarget: 'signup',
  },
  requires_connection: {
    titleKey: 'unlock.privacy.connection.title',
    bodyKey: 'unlock.privacy.connection.body',
  },
} as const;

function notGranted(topic: string) {
  return {
    not_granted: {
      titleKey: `unlock.${topic}.title`,
      bodyKey: `unlock.${topic}.body`,
    },
  } as const;
}

function sameWhenBlocked(topic: string) {
  const { not_granted } = notGranted(topic);
  return { not_granted, restricted: not_granted } as const;
}

function explainedAs(
  permissions: readonly AppPermission[],
  topic: string
): Record<string, ReturnType<typeof notGranted>> {
  return Object.fromEntries(
    permissions.map((permission) => [permission, notGranted(topic)])
  );
}

function usageQuotaUnlock(prefix: string) {
  return {
    quota_exhausted: {
      titleKey: `${prefix}.title`,
      bodyKey: `${prefix}.body`,
      ctaTarget: 'usage',
      secondaryCta: 'wait_for_reset',
    },
  } as const;
}

const STATIC_POLICY_UNLOCK_REFS: NonNullable<
  PermissionPolicy<AppPolicyKey, AppLimit>['unlockRefs']
> = {
  [PERMISSION.spacesJoin]: notGranted('space-private'),
  [PERMISSION.spacesInviteUser]: sameWhenBlocked('space-invite'),
  [PERMISSION.puzzlesEditAttempt]: notGranted('attempt-owner'),
  [PERMISSION.billingView]: notGranted('billing-off'),
  [PERMISSION.friendsUse]: {
    requires_account: {
      titleKey: 'unlock.friends.title',
      bodyKey: 'unlock.friends.body',
      ctaTarget: 'signup',
    },
  },
  [PERMISSION.peopleSearch]: {
    requires_account: {
      titleKey: 'unlock.people-search.title',
      bodyKey: 'unlock.people-search.body',
      ctaTarget: 'signup',
    },
  },
  [PERMISSION.notificationsReceive]: {
    requires_account: {
      titleKey: 'unlock.notifications.title',
      bodyKey: 'unlock.notifications.body',
      ctaTarget: 'signup',
    },
  },
  [PERMISSION.billingSubscribe]: {
    requires_account: {
      titleKey: 'unlock.billing-subscribe.title',
      ctaTarget: 'signup',
    },
    ...notGranted('subscribe-unavailable'),
  },
  [PERMISSION.billingManage]: {
    ...SIGN_UP_UNLOCK,
    ...notGranted('billing-off'),
  },
  [PERMISSION.profileDeleteAccount]: PRIVACY_UNLOCK,
  [PERMISSION.profileExportData]: PRIVACY_UNLOCK,
  [LIMIT.unfinishedMultiplayerGames]: {
    limit_reached: {
      titleKey: 'unlock.multiplayer.finish.title',
      bodyKey: 'unlock.multiplayer.finish.body',
    },
    restricted: {
      titleKey: 'unlock.game-session.finish.title',
      bodyKey: 'unlock.game-session.finish.body',
    },
  },
  [PERMISSION.puzzlesCustomizeFeed]: SIGN_UP_UNLOCK,
  [PERMISSION.profileReact]: SIGN_UP_UNLOCK,
  [PERMISSION.friendsSendRequest]: {
    ...SIGN_UP_UNLOCK,
    ...sameWhenBlocked('friend-request'),
  },
  [PERMISSION.friendsCancelRequest]: SIGN_UP_UNLOCK,
  [PERMISSION.friendsAnswerRequest]: SIGN_UP_UNLOCK,
  [PERMISSION.adminAccess]: { ...SIGN_UP_UNLOCK, ...notGranted('team-only') },
  [PERMISSION.puzzlesManage]: {
    ...SIGN_UP_UNLOCK,
    ...notGranted('puzzle-management'),
  },
  [LIMIT.hostedSpaces]: {
    limit_reached: {
      titleKey: 'unlock.hosted-spaces.title',
      bodyKey: 'unlock.hosted-spaces.body',
      ctaTarget: 'billing',
    },
  },
  [ACTION.matchedGameStart]: {
    quota_exhausted: {
      titleKey: 'unlock.matched.keep-playing.title',
      bodyKey: 'unlock.matched.keep-playing.body',
      ctaTarget: 'signup',
      secondaryCta: 'wait_for_reset',
    },
  },
  [ACTION.puzzleRatedSolve]: {
    quota_exhausted: {
      titleKey: 'unlock.rated.limit.title',
      bodyKey: 'unlock.rated.limit.body',
      ctaTarget: 'signup',
      secondaryCta: 'wait_for_reset',
    },
  },
  [ACTION.puzzleHintUse]: usageQuotaUnlock('unlock.hint.limit'),
  [ACTION.puzzlePlayStart]: usageQuotaUnlock('unlock.puzzle-play.limit'),
  [ACTION.onlineGameStart]: usageQuotaUnlock('unlock.online-game.limit'),
};

export type PolicyUnlockPermissionGroups = {
  readonly spaceHost: readonly AppPermission[];
  readonly spaceMember: readonly AppPermission[];
  readonly gameCreator: readonly AppPermission[];
  readonly puzzleAuthor: readonly AppPermission[];
  readonly teamPages: readonly AppPermission[];
  readonly profileViews: readonly AppPermission[];
};

export function buildPolicyUnlockRefs(
  groups: PolicyUnlockPermissionGroups
): NonNullable<PermissionPolicy<AppPolicyKey, AppLimit>['unlockRefs']> {
  return {
    ...explainedAs(groups.spaceHost, 'host-only'),
    ...explainedAs(groups.spaceMember, 'members-only'),
    ...explainedAs(groups.gameCreator, 'game-creator-only'),
    ...explainedAs(groups.puzzleAuthor, 'author-only'),
    ...explainedAs(groups.teamPages, 'team-only'),
    ...Object.fromEntries(
      groups.profileViews.map((view) => [
        view,
        sameWhenBlocked('profile-private'),
      ])
    ),
    ...STATIC_POLICY_UNLOCK_REFS,
  };
}
