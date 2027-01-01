import { describe, expect, test } from 'bun:test';
import { composeSubClients } from '@product/app-module-client/compose-client';
import { APP_SUB_CLIENTS } from '@product/app-shell-client/app-sub-clients';
import { APP, APP_SUBS } from '@product/app-shell-shared/app-subs';

const DATA_NAMES = [
  'auth',
  'account-privacy',
  'profile',
  'client-config',
  'spaces',
  'friends',
  'notifications',
  'game-puzzle',
  'puzzle-catalogue',
  'game-session',
  'billing',
  'permissions',
  'observatory',
  'feedback',
] as const;

const CLIENT_NAMES = [
  'profile',
  'account-privacy',
  'quick-play',
  'spaces',
  'puzzle-link',
  'multiplayer-link',
  'friends',
  'notifications',
  'search',
  'billing',
  'permissions',
  'observatory',
  'puzzle-catalogue',
] as const;

const TABLE_NAMES = [
  'auth_account_devices',
  'auth_consumed_room_tickets',
  'auth_devices',
  'auth_external_accounts',
  'auth_issued_room_tickets',
  'auth_users',
  'billing_account_closures',
  'billing_cancellation_feedback',
  'billing_payment_evidence',
  'billing_reconciliation_progress',
  'billing_subscriptions',
  'bug_report_daily_limits',
  'bug_reports',
  'chess_game_session_seats',
  'chess_multiplayer_commands',
  'chess_multiplayer_device_control',
  'chess_multiplayer_games',
  'chess_multiplayer_hands',
  'chess_multiplayer_hidden',
  'chess_multiplayer_players',
  'chess_multiplayer_ratings',
  'chess_multiplayer_reports',
  'chess_multiplayer_setups',
  'chess_multiplayer_thinking_times',
  'chess_opponent_searches',
  'chess_puzzle_feed_settings',
  'chess_puzzle_interactions',
  'chess_puzzle_load',
  'chess_puzzle_profiles',
  'chess_puzzle_rating_events',
  'chess_puzzles',
  'client_config',
  'friends_blocks',
  'friends_friendships',
  'friends_reports',
  'friends_requests',
  'game_finished_sessions',
  'game_lesson_completions',
  'match_history',
  'match_history_extra_seats',
  'match_history_spaces',
  'notifications',
  'notifications_push_devices',
  'permissions_quota_ledger',
  'permissions_rule_changes',
  'permissions_rules',
  'population_live_sessions',
  'profile',
  'profile_account_privacy',
  'profile_activity_posts',
  'profile_activity_reactions',
  'profile_deletion_receipts',
  'profile_details',
  'profile_legal_preservations',
  'profile_privacy_settings',
  'puzzle_content_attempts',
  'puzzle_content_completions',
  'puzzle_content_daily_results',
  'puzzle_content_documents',
  'puzzle_content_drafts',
  'puzzle_content_pack_items',
  'puzzle_content_positions',
  'puzzle_content_publications',
  'puzzle_content_revisions',
  'spaces',
  'spaces_kept_rooms',
  'spaces_open_sessions',
  'spaces_users',
] as const;

const QUERY_NAMES = [
  'accessRulePreview',
  'billingSummary',
  'chessMultiplayerSession',
  'chessMultiplayerSpace',
  'chessPuzzleById',
  'chessPuzzleFeedSettings',
  'chessPuzzleImport',
  'chessPuzzleInteractions',
  'chessPuzzleNearest',
  'chessPuzzlePool',
  'chessPuzzleProfile',
  'chessPuzzleRatingEvents',
  'clientConfig',
  'deletionReceipts',
  'downloadPersonalDataExport',
  'finishedGameSessions',
  'friendActivity',
  'friendRequests',
  'friendships',
  'gameSessionSeats',
  'headToHead',
  'matchActivity',
  'matchKeptActivity',
  'matchKeptRecord',
  'matchLeaderboard',
  'matchRecord',
  'matchmakingStats',
  'myCancellationFeedback',
  'myLessonCompletions',
  'mySpaceUsers',
  'mySpaces',
  'mySubscription',
  'notificationsActive',
  'observatory.liveSession',
  'observatory.onlineNow',
  'onlineSpaceHosts',
  'openSpaceSessions',
  'ownAccountDevices',
  'ownAccountPrivacy',
  'ownDevices',
  'ownExternalAccounts',
  'ownPrivacySettings',
  'ownProfile',
  'ownProfileDetails',
  'ownUser',
  'permissionQuotaLedger',
  'permissionRules',
  'profilesByIds',
  'pushSetup',
  'puzzleCatalogueSource',
  'puzzleContentAttemptsOwned',
  'puzzleContentCompletionsOwned',
  'puzzleContentDocumentsById',
  'puzzleContentDraftCopies',
  'puzzleContentEditions',
  'puzzleContentOwned',
  'puzzleContentPackItems',
  'puzzleContentPackProgress',
  'puzzleContentPlatformPacks',
  'puzzleContentPositionsOwned',
  'puzzleContentPublished',
  'puzzleDailyResultsOwned',
  'ratingLeaderboard',
  'recommendedFriends',
  'recommendedSpaces',
  'reportQueue',
  'searchPeople',
  'searchProfiles',
  'spaceByLink',
  'userAchievements',
  'userActivityFeed',
  'userBlocks',
  'userFriendsList',
  'userProfileView',
] as const;

const MUTATION_NAMES = [
  'abortMultiplayer',
  'acceptFriendRequest',
  'acceptMultiplayerDraw',
  'acceptMultiplayerRematch',
  'addSpaceUser',
  'appendPuzzleInteraction',
  'applyEnsuredUsername',
  'archiveNotification',
  'blockUser',
  'cancelFriendRequest',
  'changePuzzleAttempt',
  'chooseMultiplayerSetup',
  'choosePuzzleContentDraft',
  'choosePuzzleContinuation',
  'claimMultiplayerDraw',
  'claimMultiplayerWin',
  'claimUsername',
  'closeEndedOpenSessions',
  'closeStoppedOpenSessions',
  'completeGameLesson',
  'confirmAccountDeletion',
  'confirmCheckoutReturn',
  'consumeQuota',
  'createPuzzleContent',
  'createPuzzleFromPack',
  'createSpace',
  'declineFriendRequest',
  'declineMultiplayerDraw',
  'declineMultiplayerRematch',
  'dismissMultiplayerResultNotice',
  'dismissNotification',
  'editPuzzlePack',
  'endSpace',
  'ensureDevice',
  'ensureProfile',
  'findChessOpponent',
  'findNewChessOpponent',
  'joinSpace',
  'leaveSpace',
  'markAllNotificationsRead',
  'markNotificationRead',
  'markSpaceJoinAnnounced',
  'noteGameSessionSeats',
  'observatory.watchLiveSession',
  'offerMultiplayerDraw',
  'offerMultiplayerRematch',
  'openBillingPortal',
  'patchAvatar',
  'performNotificationAction',
  'playMultiplayerMove',
  'preparedOpponentSearch@v1',
  'publishAccessRules',
  'publishPuzzleContent',
  'ratePuzzleAttempt',
  'refreshSubscription',
  'removeFriend',
  'removeSpaceUser',
  'renameSpace',
  'renewOpponentSearch',
  'reportMultiplayerOpponent',
  'requestPersonalDataExport',
  'resetGameLessonProgress',
  'resignMultiplayer',
  'restartPuzzleAttempt',
  'reviewReport',
  'savePuzzleContentDraft',
  'savePuzzleFeedSettings',
  'sendFriendRequest',
  'setPushQuietHours',
  'setSpaceDiscoverable',
  'setTurnMuted',
  'settleMultiplayerClock',
  'shareCancellationFeedback',
  'startCheckout',
  'startPuzzleAttempt',
  'startPuzzleImport',
  'startPuzzlePlaytest',
  'startSpace',
  'stopFindingChessOpponent',
  'stopPuzzleImport',
  'stopSpace',
  'synchronizeLiveMatch',
  'takeControlAndStopOpponentSearch@v1',
  'takeMultiplayerDeviceControl',
  'takeMultiplayerSeatBack',
  'toggleActivityReaction',
  'turnOffPush',
  'turnOnPush',
  'unblockUser',
  'updatePrivacySettings',
  'updateProfileAppearance',
  'updateProfileDetails',
  'uploadCatalogueSource',
  'validatePuzzleContentDraft',
  'withdrawPreparedOpponentSearch@v1',
  'withdrawPuzzleContent',
] as const;

function expectDepthOne(
  nodes: readonly { readonly subs?: readonly unknown[] | undefined }[]
): void {
  for (const node of nodes) expect(node.subs ?? []).toEqual([]);
}

describe('shipped subs', () => {
  test('the data fold is the flat sibling list in shipped order', () => {
    expect(APP_SUBS.map((sub) => sub.name)).toEqual([...DATA_NAMES]);
    expect(APP.subNames).toEqual([...DATA_NAMES]);
    expect(APP.subNames).not.toContain('search');
    expectDepthOne(APP_SUBS);
  });

  // regression: shipped-sub-private-setup-inventory
  test('the data fold still yields the shipped tables, queries, and mutations', async () => {
    // regression: puzzle-publication-table-unlisted-in-shipped-contract
    expect(APP.tableNames).toEqual([...TABLE_NAMES]);
    expect(Object.keys(APP.queries).sort()).toEqual([...QUERY_NAMES]);
    expect(Object.keys(await APP.mutations()).sort()).toEqual([
      ...MUTATION_NAMES,
    ]);
  });

  test('administration lives under /admin and loads only when opened', () => {
    const { routes } = composeSubClients(APP_SUB_CLIENTS);
    const admin = routes.filter((route) => /^\/admin(?:\/|$)/.test(route.path));
    expect(admin.map((route) => route.path)).toContain('/admin');
    expect(admin.map((route) => route.path)).toContain('/admin/puzzles');
    expect(admin.map((route) => route.path)).toContain('/admin/observatory');
    expect(routes.map((route) => route.path)).not.toContain('/puzzles');
    for (const route of admin)
      expect(route.component).toHaveProperty('preload');
  });

  test('every screen behind the tabs loads only when opened', () => {
    const { routes } = composeSubClients(APP_SUB_CLIENTS);
    const loadedAtStart = routes.filter(
      (route) => route.tab !== true && !('preload' in route.component)
    );
    expect(loadedAtStart.map((route) => route.path)).toEqual([]);
  });

  test('the client list is flat, and search sits between notifications and billing', () => {
    expect(APP_SUB_CLIENTS.map((sub) => sub.name)).toEqual([...CLIENT_NAMES]);
    expect(composeSubClients(APP_SUB_CLIENTS).subNames).toEqual([
      ...CLIENT_NAMES,
    ]);
    expectDepthOne(APP_SUB_CLIENTS);
    const names = [...CLIENT_NAMES];
    expect(names.indexOf('search')).toBe(names.indexOf('notifications') + 1);
    expect(names.indexOf('billing')).toBe(names.indexOf('search') + 1);
  });
});
