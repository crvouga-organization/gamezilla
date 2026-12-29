import { defineCatalog } from '@platform/policy-shared/catalog';
import type { PermissionPolicy } from '@platform/policy-shared/policy';

export const PERMISSION = defineCatalog({
  adminAccess: 'admin:access',
  observatoryView: 'observatory:view',
  observatoryWatch: 'observatory:watch',
  friendsUse: 'friends:use',
  peopleSearch: 'people:search',
  notificationsReceive: 'notifications:receive',
  profileDeleteAccount: 'profile:delete-account',
  profileExportData: 'profile:export-data',
  profileEdit: 'profile:edit',
  profileShowMembershipBadge: 'profile:show-membership-badge',
  profileApplyTheme: 'profile:apply-theme',
  spacesApplyTheme: 'spaces:apply-theme',
  profileReact: 'profile:react',
  profileView: 'profile:view',
  profileViewActivity: 'profile:view-activity',
  profileViewFriends: 'profile:view-friends',
  profileViewMatches: 'profile:view-matches',
  profileViewStats: 'profile:view-stats',
  profileViewPresence: 'profile:view-presence',
  friendsSendRequest: 'friends:send-request',
  friendsCancelRequest: 'friends:cancel-request',
  friendsAnswerRequest: 'friends:answer-request',
  billingView: 'billing:view',
  billingSubscribe: 'billing:subscribe',
  billingManage: 'billing:manage',
  matchmakingUse: 'matchmaking:use',
  matchmakingView: 'matchmaking:view',
  matchmakingStop: 'matchmaking:stop',
  matchmakingChangeRange: 'matchmaking:change-range',
  gameMultiplayerWatch: 'chess:multiplayer-watch',
  gameMultiplayerPlay: 'chess:multiplayer-play',
  gameMultiplayerResign: 'chess:multiplayer-resign',
  gameMultiplayerControl: 'chess:multiplayer-control',
  matchmakingSeekForSpace: 'matchmaking:seek-for-space',
  puzzlesPlay: 'puzzles:play',
  puzzlesCustomizeFeed: 'puzzles:customize-feed',
  puzzlesManage: 'puzzles:manage',
  puzzlesCreateContent: 'puzzles:create-content',
  puzzlesReadOwnContent: 'puzzles:read-own-content',
  puzzlesEditContent: 'puzzles:edit-content',
  puzzlesPublishContent: 'puzzles:publish-content',
  puzzlesPlaytestContent: 'puzzles:playtest-content',
  puzzlesEditAttempt: 'puzzles:edit-attempt',
  gameSessionCreate: 'chess:custom-create',
  gameSessionConfigure: 'chess:custom-configure',
  gameSessionInvite: 'chess:custom-invite',
  gameSessionBot: 'chess:custom-bot',
  gameSessionStart: 'chess:custom-start',
  gameSessionCancel: 'chess:custom-cancel',
  gameSessionJoin: 'chess:custom-join',
  gameSessionWatch: 'chess:custom-watch',
  gameSessionPlay: 'chess:custom-play',
  gameSessionRunLocal: 'chess:custom-run-local',
  spacesStart: 'spaces:start',
  spacesCreate: 'spaces:create',
  spacesJoin: 'spaces:join',
  spacesLeave: 'spaces:leave',
  spacesParticipate: 'spaces:participate',
  spacesRename: 'spaces:rename',
  spacesStop: 'spaces:stop',
  spacesEnd: 'spaces:end',
  spacesManageMembers: 'spaces:manage-members',
  spacesSelectGame: 'spaces:select-game',
  spacesShowScreen: 'spaces:show-screen',
  spacesLeadPuzzle: 'spaces:lead-puzzle',
  spacesLeadClassroom: 'spaces:lead-classroom',
  spacesRunRoom: 'spaces:run-room',
  spacesInviteUser: 'spaces:invite-user',
});
export type AppPermission = (typeof PERMISSION)[keyof typeof PERMISSION];

export const MEMBERSHIP_BENEFITS = [
  PERMISSION.profileShowMembershipBadge,
  PERMISSION.profileApplyTheme,
  PERMISSION.spacesApplyTheme,
] as const;

export const LIMIT = defineCatalog({
  hostedSpaces: 'spaces:hosted',
  unfinishedMultiplayerGames: 'chess:unfinished-multiplayer-games',
});
export type AppLimit = (typeof LIMIT)[keyof typeof LIMIT];

export const ACTION = defineCatalog({
  puzzleRatedSolve: 'puzzle.rated.solve',
  puzzleHintUse: 'puzzle.hint.use',
  puzzlePlayStart: 'puzzle.play.start',
  onlineGameStart: 'game.online.start',
  matchedGameStart: 'game.matched.start',
  bugReportSubmit: 'bug-report.submit',
});
export type AppAction = (typeof ACTION)[keyof typeof ACTION];

export const QUOTA_ACTIONS = [
  ACTION.puzzleRatedSolve,
  ACTION.puzzleHintUse,
  ACTION.puzzlePlayStart,
  ACTION.onlineGameStart,
  ACTION.matchedGameStart,
  ACTION.bugReportSubmit,
] as const;
export type AppQuota = (typeof QUOTA_ACTIONS)[number];

export const LEDGER_QUOTA_ACTIONS = [
  ACTION.puzzleRatedSolve,
  ACTION.puzzleHintUse,
  ACTION.puzzlePlayStart,
  ACTION.onlineGameStart,
] as const;

export type AppPolicyKey = AppPermission | AppAction;

export type AppGrantKey = Exclude<AppPolicyKey, AppQuota>;

export function isQuotaAction(action: string): action is AppQuota {
  return QUOTA_ACTIONS.some((quota) => quota === action);
}

export const ROLE = defineCatalog({
  admin: 'admin',
  baseline: 'baseline',
  planGuest: 'plan:guest',
  planFree: 'plan:free',
  planPaid: 'plan:paid',
  membershipHost: 'membership:host',
  puzzleAuthor: 'puzzle:author',
  puzzlePlayer: 'puzzle:player',
  spaceMember: 'space:member',
  spaceHost: 'space:host',
  friendRequestSender: 'friend-request:sender',
  friendRequestRecipient: 'friend-request:recipient',
  personSelf: 'person:self',
  personRequestable: 'person:requestable',
  personRequestableInCommon: 'person:requestable-in-common',
  personInvitable: 'person:invitable',
  personInvitableFriend: 'person:invitable-friend',
  gameSessionCreator: 'game-session:creator',
});
export type AppRole = (typeof ROLE)[keyof typeof ROLE];
export type PlanRole =
  | typeof ROLE.planGuest
  | typeof ROLE.planFree
  | typeof ROLE.planPaid;
export type SpacePresenceRole = 'host' | 'guest';

export type UsageLimitsByIdentity = {
  readonly guest: number | null;
  readonly account: number | null;
};

export type UsageLimitsConfig = {
  readonly matchedGames: UsageLimitsByIdentity;
  readonly onlineGames: UsageLimitsByIdentity;
  readonly puzzlesPlayed: UsageLimitsByIdentity;
  readonly ratedPuzzles: UsageLimitsByIdentity;
  readonly puzzleHints: UsageLimitsByIdentity;
  readonly hostedSpaces: UsageLimitsByIdentity;
  readonly bugReports: UsageLimitsByIdentity;
};

export const DEFAULT_USAGE_LIMITS: UsageLimitsConfig = {
  matchedGames: { guest: null, account: null },
  onlineGames: { guest: null, account: null },
  puzzlesPlayed: { guest: null, account: null },
  ratedPuzzles: { guest: null, account: null },
  puzzleHints: { guest: null, account: null },
  hostedSpaces: { guest: null, account: null },
  bugReports: { guest: 20, account: 100 },
};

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
  [PERMISSION.profileShowMembershipBadge]: {
    ...SIGN_UP_UNLOCK,
    ...notGranted('appearance'),
  },
  [PERMISSION.profileApplyTheme]: {
    ...SIGN_UP_UNLOCK,
    ...notGranted('appearance'),
  },
  [PERMISSION.spacesApplyTheme]: {
    ...SIGN_UP_UNLOCK,
    ...notGranted('appearance'),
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
      ctaTarget: 'usage',
    },
  },
  [ACTION.matchedGameStart]: usageQuotaUnlock('unlock.matched.keep-playing'),
  [ACTION.puzzleRatedSolve]: usageQuotaUnlock('unlock.rated.limit'),
  [ACTION.puzzleHintUse]: usageQuotaUnlock('unlock.hint.limit'),
  [ACTION.puzzlePlayStart]: usageQuotaUnlock('unlock.puzzle-play.limit'),
  [ACTION.onlineGameStart]: usageQuotaUnlock('unlock.online-game.limit'),
};

type PolicyUnlockPermissionGroups = {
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
