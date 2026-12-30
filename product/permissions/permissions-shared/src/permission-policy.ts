import type {
  PermissionPolicy,
  RoleSpec,
} from '@platform/policy-shared/policy';
import { definePolicy } from '@platform/policy-shared/policy';
import type { QuotaGrant } from '@platform/policy-shared/quota-window';
import { quotasOf } from '@platform/policy-shared/resolve';
import { createSubject } from '@platform/policy-shared/subject';
import type { AccessConfiguration } from '@product/product-identity-shared/access-content';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
import { ENTITLEMENT, PURCHASE } from './access-facts';
import type {
  AppLimit,
  AppPermission,
  AppPolicyKey,
  AppQuota,
  AppRole,
  UsageLimitsByIdentity,
  UsageLimitsConfig,
} from './permission-catalog';
import {
  ACTION,
  buildPolicyUnlockRefs,
  DEFAULT_USAGE_LIMITS,
  LIMIT,
  OFFER_BENEFITS,
  PERMISSION,
  ROLE,
} from './permission-catalog';
import { PROFILE_SECTIONS, type ProfileSection } from './resource-roles';

export { DEFAULT_USAGE_LIMITS, type UsageLimitsConfig };

export const PERMISSION_POLICY_VERSION = '2026-12-29.5';

const ADMIN_PERMISSIONS = [
  PERMISSION.adminAccess,
  PERMISSION.puzzlesManage,
  PERMISSION.observatoryView,
  PERMISSION.observatoryWatch,
] as const;

const UNLIMITED: QuotaGrant = { limit: null, window: 'day' };

export const MATCHED_GAMES_LEFT_SHOWN_AT = 3;

const BUG_REPORT_ADMIN: QuotaGrant = {
  limit: null,
  window: 'day',
  resetBoundary: 'utcMidnight',
};

const ADMIN_QUOTAS = {
  [ACTION.bugReportSubmit]: BUG_REPORT_ADMIN,
} as const;

function dailyQuota(limit: number | null): QuotaGrant {
  return limit === null
    ? UNLIMITED
    : { limit, window: 'day', resetBoundary: 'utcMidnight' };
}

function buildIdentityQuotas(
  limits: UsageLimitsConfig,
  identity: keyof UsageLimitsByIdentity
): Readonly<Record<AppQuota, QuotaGrant>> {
  return {
    [ACTION.puzzleRatedSolve]: dailyQuota(limits.ratedPuzzles[identity]),
    [ACTION.puzzleHintUse]: dailyQuota(limits.puzzleHints[identity]),
    [ACTION.puzzlePlayStart]: dailyQuota(limits.puzzlesPlayed[identity]),
    [ACTION.onlineGameStart]: dailyQuota(limits.onlineGames[identity]),
    [ACTION.matchedGameStart]: dailyQuota(limits.matchedGames[identity]),
    [ACTION.bugReportSubmit]: dailyQuota(limits.bugReports[identity]),
  };
}

const ACCOUNT_ONLY: readonly AppPermission[] = [
  ...OFFER_BENEFITS,
  PERMISSION.adminAccess,
  PERMISSION.puzzlesManage,
  PERMISSION.friendsUse,
  PERMISSION.peopleSearch,
  PERMISSION.notificationsReceive,
  PERMISSION.profileDeleteAccount,
  PERMISSION.profileExportData,
  PERMISSION.billingSubscribe,
  PERMISSION.billingManage,
  PERMISSION.puzzlesCustomizeFeed,
  PERMISSION.profileReact,
  PERMISSION.friendsSendRequest,
  PERMISSION.friendsCancelRequest,
  PERMISSION.friendsAnswerRequest,
];

const BILLING_OFFER: readonly AppPermission[] = [
  PERMISSION.billingView,
  PERMISSION.billingSubscribe,
  PERMISSION.billingManage,
];

const TEAM_PAGES = ADMIN_PERMISSIONS.filter(
  (permission) => permission !== PERMISSION.puzzlesManage
);

const MATCHMAKING_PERMISSIONS: readonly AppPermission[] = [
  PERMISSION.matchmakingUse,
  PERMISSION.matchmakingView,
  PERMISSION.matchmakingStop,
  PERMISSION.matchmakingChangeRange,
  PERMISSION.gameMultiplayerPlay,
  PERMISSION.gameMultiplayerResign,
];

const ACCOUNT_PERMISSIONS: readonly AppPermission[] = [
  PERMISSION.friendsUse,
  PERMISSION.peopleSearch,
  PERMISSION.notificationsReceive,
  PERMISSION.profileDeleteAccount,
  PERMISSION.profileExportData,
  PERMISSION.profileReact,
  PERMISSION.billingManage,
  ...MATCHMAKING_PERMISSIONS,
  PERMISSION.puzzlesPlay,
  PERMISSION.puzzlesCustomizeFeed,
  PERMISSION.spacesStart,
  PERMISSION.spacesCreate,
  PERMISSION.spacesJoin,
];

const PROFILE_VIEW: Readonly<Record<ProfileSection, AppPermission>> = {
  profile: PERMISSION.profileView,
  activity: PERMISSION.profileViewActivity,
  friends: PERMISSION.profileViewFriends,
  matches: PERMISSION.profileViewMatches,
  stats: PERMISSION.profileViewStats,
  presence: PERMISSION.profileViewPresence,
};

const PROFILE_VIEWS = PROFILE_SECTIONS.map((section) => PROFILE_VIEW[section]);

function audienceRoles(section: ProfileSection): readonly [string, Role][] {
  const level = `${section}Audience`;
  const permissions = [PROFILE_VIEW[section]];
  return [
    [
      `audience:${section}`,
      {
        when: { relation: 'other', accountPrivate: false, [level]: 'everyone' },
        permissions,
      },
    ],
    [
      `audience:${section}:friend`,
      {
        when: { relation: 'friend', [level]: ['everyone', 'friends'] },
        permissions,
      },
    ],
  ];
}

const SPACE_MEMBER_PERMISSIONS: readonly AppPermission[] = [
  PERMISSION.spacesParticipate,
  PERMISSION.spacesLeave,
  PERMISSION.gameSessionJoin,
  PERMISSION.gameSessionWatch,
  PERMISSION.gameMultiplayerWatch,
  PERMISSION.gameSessionPlay,
];

const SPACE_HOST_PERMISSIONS: readonly AppPermission[] = [
  PERMISSION.spacesRename,
  PERMISSION.spacesStop,
  PERMISSION.spacesEnd,
  PERMISSION.spacesManageMembers,
  PERMISSION.spacesSelectGame,
  PERMISSION.spacesShowScreen,
  PERMISSION.spacesLeadPuzzle,
  PERMISSION.spacesLeadClassroom,
  PERMISSION.spacesRunRoom,
  PERMISSION.gameSessionCreate,
  PERMISSION.gameMultiplayerControl,
  PERMISSION.matchmakingSeekForSpace,
];

const GAME_CREATOR_PERMISSIONS: readonly AppPermission[] = [
  PERMISSION.gameSessionConfigure,
  PERMISSION.gameSessionInvite,
  PERMISSION.gameSessionBot,
  PERMISSION.gameSessionStart,
  PERMISSION.gameSessionCancel,
  PERMISSION.gameSessionRunLocal,
];

const PUZZLE_AUTHOR_PERMISSIONS: readonly AppPermission[] = [
  PERMISSION.puzzlesEditContent,
  PERMISSION.puzzlesPublishContent,
  PERMISSION.puzzlesPlaytestContent,
];

type Role = RoleSpec<AppPolicyKey, AppLimit>;

const SOCIAL_ROLES: Readonly<Record<string, Role>> = {
  [ROLE.friendRequestSender]: {
    permissions: [PERMISSION.friendsCancelRequest],
  },
  [ROLE.friendRequestRecipient]: {
    permissions: [PERMISSION.friendsAnswerRequest],
  },
  [ROLE.personSelf]: {
    when: { relation: 'self' },
    permissions: [...PROFILE_VIEWS],
  },
  [ROLE.personRequestable]: {
    when: { relation: 'other', friendRequestsFrom: 'everyone' },
    permissions: [PERMISSION.friendsSendRequest],
  },
  [ROLE.personRequestableInCommon]: {
    when: {
      relation: 'other',
      friendRequestsFrom: 'friends_of_friends',
      friendInCommon: true,
    },
    permissions: [PERMISSION.friendsSendRequest],
  },
  [ROLE.personInvitable]: {
    when: { relation: ['other', 'friend'], spaceInvitesFrom: 'everyone' },
    permissions: [PERMISSION.spacesInviteUser],
  },
  [ROLE.personInvitableFriend]: {
    when: { relation: 'friend', spaceInvitesFrom: 'friends' },
    permissions: [PERMISSION.spacesInviteUser],
  },
  ...Object.fromEntries(PROFILE_SECTIONS.flatMap(audienceRoles)),
};

const POLICY_RESTRICTIONS: NonNullable<
  PermissionPolicy<AppPolicyKey, AppLimit>['restrictions']
> = {
  accountOnly: {
    when: { auth: 'anonymous' },
    deny: ACCOUNT_ONLY,
    reason: 'requires_account',
  },
  billingOff: {
    when: { billing: 'off' },
    deny: BILLING_OFFER,
    reason: 'not_granted',
  },
  blockedPerson: {
    when: { relation: 'blocked' },
    deny: [
      PERMISSION.friendsSendRequest,
      PERMISSION.spacesInviteUser,
      ...PROFILE_VIEWS,
    ],
    reason: 'restricted',
  },
  spectatorCannotPlay: {
    when: { spaceInControl: false },
    deny: [PERMISSION.gameSessionJoin, PERMISSION.gameSessionPlay],
    reason: 'not_granted',
  },
  spectatingHostCannotLeave: {
    when: { spaceInControl: false, spacePresence: 'host' },
    deny: [PERMISSION.spacesLeave],
    reason: 'not_granted',
  },
  spaceClosedToOutsider: {
    when: {
      spaceVisibility: 'private',
      spaceListed: false,
      spaceFriendOfHost: false,
      spacePresence: null,
    },
    deny: [PERMISSION.spacesJoin],
    reason: 'not_granted',
  },
  alreadySubscribed: {
    when: { [PURCHASE]: 'live' },
    deny: [PERMISSION.billingSubscribe],
    reason: 'not_granted',
  },
};

const POLICY_UNLOCK_REFS = buildPolicyUnlockRefs({
  spaceHost: SPACE_HOST_PERMISSIONS,
  spaceMember: SPACE_MEMBER_PERMISSIONS,
  gameCreator: GAME_CREATOR_PERMISSIONS,
  puzzleAuthor: PUZZLE_AUTHOR_PERMISSIONS,
  teamPages: TEAM_PAGES,
  profileViews: PROFILE_VIEWS,
});

function profileGrants(
  access: AccessConfiguration,
  audience: 'account' | 'entitled'
) {
  const grants: AppPermission[] = [];
  const includes = (target = 'entitled') =>
    target === 'account' || (target === 'entitled' && audience === 'entitled');
  if (includes(access.grants?.badge)) grants.push(PERMISSION.profileShowBadge);
  if (includes(access.grants?.profileTheme))
    grants.push(PERMISSION.profileApplyTheme);
  return grants;
}

function buildAccountRoles(
  limits: UsageLimitsConfig,
  access: AccessConfiguration
): Readonly<Record<string, Role>> {
  const host = access.grants?.spaceTheme ?? 'entitled';
  const permissions =
    access.checkout === false
      ? ACCOUNT_PERMISSIONS
      : [...ACCOUNT_PERMISSIONS, PERMISSION.billingSubscribe];
  const accountUsage = {
    limits: {
      [LIMIT.hostedSpaces]: limits.hostedSpaces.account,
      [LIMIT.unfinishedMultiplayerGames]: 1,
    },
    quotas: buildIdentityQuotas(limits, 'account'),
  };
  return {
    [ROLE.guest]: {
      when: { auth: 'anonymous' },
      permissions: [
        PERMISSION.puzzlesPlay,
        PERMISSION.spacesStart,
        PERMISSION.spacesCreate,
        PERMISSION.spacesJoin,
        ...MATCHMAKING_PERMISSIONS,
      ],
      limits: {
        [LIMIT.hostedSpaces]: limits.hostedSpaces.guest,
        [LIMIT.unfinishedMultiplayerGames]: 1,
      },
      quotas: buildIdentityQuotas(limits, 'guest'),
    },
    [ROLE.account]: {
      when: { auth: 'verified', [ENTITLEMENT]: 'none' },
      permissions: [...permissions, ...profileGrants(access, 'account')],
      ...accountUsage,
    },
    [ROLE.customHost]: {
      when: {
        auth: 'verified',
        controlsSpace: true,
        ...(host === 'account' ? {} : { [ENTITLEMENT]: 'active' }),
      },
      permissions:
        host === 'account' || host === 'entitled'
          ? [PERMISSION.spacesApplyTheme]
          : [],
    },
    [ROLE.entitled]: {
      when: { auth: 'verified', [ENTITLEMENT]: 'active' },
      permissions: [...permissions, ...profileGrants(access, 'entitled')],
      ...accountUsage,
    },
  };
}

function buildRoles(
  limits: UsageLimitsConfig,
  adminAccountIds: readonly string[],
  access: AccessConfiguration
): Readonly<Record<string, Role>> {
  return {
    [ROLE.baseline]: {
      when: 'always',
      permissions: [
        PERMISSION.billingView,
        PERMISSION.profileEdit,
        PERMISSION.puzzlesCreateContent,
        PERMISSION.puzzlesReadOwnContent,
      ],
    },
    ...buildAccountRoles(limits, access),
    [ROLE.puzzleAuthor]: { permissions: PUZZLE_AUTHOR_PERMISSIONS },
    [ROLE.puzzlePlayer]: { permissions: [PERMISSION.puzzlesEditAttempt] },
    ...SOCIAL_ROLES,
    [ROLE.admin]: {
      when: {
        auth: 'verified',
        accountId: [...new Set(adminAccountIds)].sort(),
      },
      permissions: [...ADMIN_PERMISSIONS],
      quotas: ADMIN_QUOTAS,
    },
    [ROLE.spaceMember]: { permissions: SPACE_MEMBER_PERMISSIONS },
    [ROLE.spaceHost]: {
      grants: [ROLE.spaceMember],
      permissions: SPACE_HOST_PERMISSIONS,
    },
    [ROLE.gameSessionCreator]: { permissions: GAME_CREATOR_PERMISSIONS },
  };
}

export type BuildPermissionPolicyOptions = {
  readonly adminAccountIds?: readonly string[];
  readonly access?: AccessConfiguration;
  readonly usageLimits?: Partial<UsageLimitsConfig>;
};

function resolveUsageLimits(
  overrides?: Partial<UsageLimitsConfig>
): UsageLimitsConfig {
  if (overrides === undefined) return DEFAULT_USAGE_LIMITS;
  return {
    matchedGames: overrides.matchedGames ?? DEFAULT_USAGE_LIMITS.matchedGames,
    onlineGames: overrides.onlineGames ?? DEFAULT_USAGE_LIMITS.onlineGames,
    puzzlesPlayed:
      overrides.puzzlesPlayed ?? DEFAULT_USAGE_LIMITS.puzzlesPlayed,
    ratedPuzzles: overrides.ratedPuzzles ?? DEFAULT_USAGE_LIMITS.ratedPuzzles,
    puzzleHints: overrides.puzzleHints ?? DEFAULT_USAGE_LIMITS.puzzleHints,
    hostedSpaces: overrides.hostedSpaces ?? DEFAULT_USAGE_LIMITS.hostedSpaces,
    bugReports: overrides.bugReports ?? DEFAULT_USAGE_LIMITS.bugReports,
  };
}

export function buildPermissionPolicy(
  options?: BuildPermissionPolicyOptions
): PermissionPolicy<AppPolicyKey, AppLimit> {
  const limits = resolveUsageLimits(options?.usageLimits);
  const access = options?.access ?? PRODUCT.access ?? {};
  return definePolicy<AppPolicyKey, AppLimit>({
    version: PERMISSION_POLICY_VERSION,
    activeFromMs: 0,
    roles: buildRoles(limits, options?.adminAccountIds ?? [], access),
    restrictions:
      access.checkout === false
        ? {
            checkoutDisabled: {
              when: 'always',
              deny: [PERMISSION.billingSubscribe],
            },
            hideInactiveOffer: {
              when: { [PURCHASE]: 'none' },
              deny: [PERMISSION.billingView],
            },
            ...POLICY_RESTRICTIONS,
          }
        : POLICY_RESTRICTIONS,
    unlockRefs: POLICY_UNLOCK_REFS,
  });
}

export const DEFAULT_PERMISSION_POLICY: PermissionPolicy<
  AppPolicyKey,
  AppLimit
> = buildPermissionPolicy();

export function permissionPolicyForAdmins(
  accountIds: readonly string[]
): PermissionPolicy<AppPolicyKey, AppLimit> {
  return buildPermissionPolicy({ adminAccountIds: accountIds });
}

export function quotaLimitForRole(
  role: AppRole,
  quota: AppQuota
): number | null {
  const grant = quotasOf(DEFAULT_PERMISSION_POLICY, createSubject([role])).get(
    quota
  );
  return grant === undefined ? null : grant.limit;
}
