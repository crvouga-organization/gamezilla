import { ownAccountPrivacy } from '@product/account-privacy-shared/account-privacy-query';
import { deletionReceipts } from '@product/account-privacy-shared/deletion-receipts-query';
import { downloadPersonalDataExport } from '@product/account-privacy-shared/download-personal-data-export-query';
import { ACCOUNT_PRIVACY_TABLES } from '@product/account-privacy-shared/tables';
import { ACCOUNT_PRIVACY_TOPIC_MAP } from '@product/account-privacy-shared/topic-map';
import { CLIENT_CONFIG_QUERIES } from '@product/app-config-shared/client-config-query';
import { CLIENT_CONFIG_TABLES } from '@product/app-config-shared/tables';
import { CLIENT_CONFIG_TOPIC_MAP } from '@product/app-config-shared/topic-map';
import {
  type ComposedSubs,
  composeSubs,
} from '@product/app-module-shared/compose';
import {
  defineSub,
  type SubManifest,
} from '@product/app-module-shared/manifest';
import { canSubscribeToTopic } from '@product/app-module-shared/sync';
import { AUTH_QUERIES } from '@product/auth-shared/queries';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { AUTH_TOPIC_MAP } from '@product/auth-shared/topic-map';
import { BILLING_QUERIES } from '@product/billing-shared/queries';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { BILLING_TOPIC_MAP } from '@product/billing-shared/topic-map';
import { FRIENDS_QUERIES } from '@product/friends-shared/queries';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import {
  FRIENDS_FOREIGN_TOPICS,
  FRIENDS_TOPIC_MAP,
} from '@product/friends-shared/topic-map';
import { multiplayerSessionQuery } from '@product/game-matchmaking-shared/multiplayer-session-query';
import { multiplayerSpaceQuery } from '@product/game-matchmaking-shared/multiplayer-space-query';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import {
  matchmakingStats,
  PROFILE_MATCH_QUERIES,
} from '@product/game-matchmaking-shared/profile-match-queries';
import {
  MULTIPLAYER_FOREIGN_TOPICS,
  MULTIPLAYER_TOPIC_MAP,
} from '@product/game-matchmaking-shared/topic-map';
import { chessPuzzleById } from '@product/game-puzzle-shared/by-id-query';
import { CONTENT_QUERIES } from '@product/game-puzzle-shared/content-query-registry';
import { chessPuzzleFeedSettings } from '@product/game-puzzle-shared/feed-settings-query';
import { chessPuzzleInteractions } from '@product/game-puzzle-shared/interactions-query';
import {
  chessPuzzleNearest,
  chessPuzzlePool,
} from '@product/game-puzzle-shared/pool-query';
import { chessPuzzleProfile } from '@product/game-puzzle-shared/profile-query';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';
import { PUZZLE_TOPIC_MAP } from '@product/game-puzzle-shared/puzzle-topic-map';
import { chessPuzzleRatingEvents } from '@product/game-puzzle-shared/rating-events-query';
import {
  GAME_SESSION_SEATS_TABLES,
  GAME_SESSION_SEATS_TOPIC_MAP,
  gameSessionSeatsQuery,
} from '@product/game-session-app-module-shared/game-session-seats';
import {
  lessonCompletions,
  lessonCompletionTopic,
  myLessonCompletions,
} from '@product/game-session-app-module-shared/lesson-completions';
import { NOTIFICATIONS_QUERIES } from '@product/notifications-shared/notifications-active-query';
import { NOTIFICATIONS_TABLES } from '@product/notifications-shared/tables';
import { NOTIFICATIONS_TOPIC_MAP } from '@product/notifications-shared/topic-map';
import { liveSession } from '@product/observatory-shared/live-session-query';
import { onlineNow } from '@product/observatory-shared/online-now-query';
import { OBSERVATORY_TABLES } from '@product/observatory-shared/tables';
import { PERMISSIONS_QUERIES } from '@product/permissions-shared/queries';
import { PERMISSIONS_TABLES } from '@product/permissions-shared/tables';
import { PERMISSIONS_TOPIC_MAP } from '@product/permissions-shared/topic-map';
import { PROFILE_QUERIES } from '@product/profile-shared/queries';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { PROFILE_TOPIC_MAP } from '@product/profile-shared/topic-map';
import { catalogueLoadQuery } from '@product/puzzle-import-shared/catalogue-load-query';
import { catalogueLoadTable } from '@product/puzzle-import-shared/catalogue-load-table';
import { CATALOGUE_LOAD_TOPIC_MAP } from '@product/puzzle-import-shared/catalogue-load-topic-map';
import { catalogueSource } from '@product/puzzle-import-shared/catalogue-source-contracts';
import { SPACE_QUERIES } from '@product/spaces-shared/queries';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import {
  SPACES_FOREIGN_TOPICS,
  SPACES_TOPIC_MAP,
} from '@product/spaces-shared/topic-map';
import type { APP as FullApp } from './app-subs';
import { BOOT_PUZZLE_CONTENTS, BOOT_TURN_GAMES } from './boot-game-plugins';

export { loadBootGamePlugins } from './boot-game-plugins';

const NO_BOOT_MUTATIONS = () => Promise.resolve([] as const);

export const SURFACED_MUTATION_NAMES: readonly string[] = [
  'abortMultiplayer',
  'acceptFriendRequest',
  'acceptMultiplayerDraw',
  'acceptMultiplayerRematch',
  'archiveNotification',
  'chooseMultiplayerSetup',
  'claimMultiplayerWin',
  'claimUsername',
  'confirmAccountDeletion',
  'declineMultiplayerDraw',
  'declineMultiplayerRematch',
  'dismissMultiplayerResultNotice',
  'dismissNotification',
  'findChessOpponent',
  'findNewChessOpponent',
  'joinSpace',
  'markAllNotificationsRead',
  'markNotificationRead',
  'offerMultiplayerDraw',
  'offerMultiplayerRematch',
  'playMultiplayerMove',
  'requestPersonalDataExport',
  'resignMultiplayer',
  'reviewReport',
  'sendFriendRequest',
  'settleMultiplayerClock',
  'startPuzzleImport',
  'stopFindingChessOpponent',
  'stopPuzzleImport',
  'takeMultiplayerSeatBack',
];

export const GAME_SERVER_MUTATIONS_BEFORE_ACCEPT: ReadonlySet<string> = new Set(
  ['findChessOpponent', 'noteGameSessionSeats', 'performNotificationAction']
);

const BOOT_SUBS: readonly SubManifest[] = [
  defineSub({
    name: 'auth',
    tables: AUTH_TABLES,
    topicMap: AUTH_TOPIC_MAP,
    sessionQueries: [
      'ownUser',
      'ownDevices',
      'ownAccountDevices',
      'ownExternalAccounts',
    ],
    queries: AUTH_QUERIES,
    mutations: NO_BOOT_MUTATIONS,
  }),
  defineSub({
    name: 'account-privacy',
    tables: ACCOUNT_PRIVACY_TABLES,
    topicMap: ACCOUNT_PRIVACY_TOPIC_MAP,
    readsForeign: ['auth_account_devices'],
    queries: [ownAccountPrivacy, downloadPersonalDataExport, deletionReceipts],
    sessionQueries: ['ownAccountPrivacy', 'deletionReceipts'],
    mutations: NO_BOOT_MUTATIONS,
  }),
  defineSub({
    name: 'profile',
    tables: PROFILE_TABLES,
    topicMap: PROFILE_TOPIC_MAP,
    sessionQueries: ['ownProfile', 'ownProfileDetails', 'ownPrivacySettings'],
    queries: PROFILE_QUERIES,
    mutations: NO_BOOT_MUTATIONS,
  }),
  defineSub({
    name: 'client-config',
    tables: CLIENT_CONFIG_TABLES,
    topicMap: CLIENT_CONFIG_TOPIC_MAP,
    sessionQueries: ['clientConfig'],
    queries: CLIENT_CONFIG_QUERIES,
    mutations: NO_BOOT_MUTATIONS,
  }),
  defineSub({
    name: 'spaces',
    tables: SPACES_TABLES,
    topicMap: SPACES_TOPIC_MAP,
    foreignTopics: SPACES_FOREIGN_TOPICS,
    readsForeign: ['friends_friendships'],
    sessionQueries: ['openSpaceSessions', 'mySpaces', 'mySpaceUsers'],
    queries: SPACE_QUERIES,
    mutations: NO_BOOT_MUTATIONS,
  }),
  defineSub({
    name: 'friends',
    tables: FRIENDS_TABLES,
    topicMap: FRIENDS_TOPIC_MAP,
    foreignTopics: FRIENDS_FOREIGN_TOPICS,
    readsForeign: ['profile', 'profile_privacy_settings'],
    sessionQueries: ['friendships', 'friendRequests', 'userBlocks'],
    queries: FRIENDS_QUERIES,
    mutations: NO_BOOT_MUTATIONS,
  }),
  defineSub({
    name: 'notifications',
    tables: NOTIFICATIONS_TABLES,
    topicMap: NOTIFICATIONS_TOPIC_MAP,
    sessionQueries: ['notificationsActive'],
    queries: NOTIFICATIONS_QUERIES,
    mutations: NO_BOOT_MUTATIONS,
  }),
  defineSub({
    name: 'game-puzzle',
    tables: PUZZLE_TABLES,
    readsForeign: [],
    topicMap: PUZZLE_TOPIC_MAP,
    sessionQueries: [
      'chessPuzzleProfile',
      'chessPuzzleFeedSettings',
      'chessPuzzleInteractions',
      'chessPuzzleRatingEvents',
    ],
    queries: [
      ...CONTENT_QUERIES,
      chessPuzzleProfile,
      chessPuzzleFeedSettings,
      chessPuzzleInteractions,
      chessPuzzleRatingEvents,
      chessPuzzlePool,
      chessPuzzleNearest,
      chessPuzzleById,
    ],
    mutations: NO_BOOT_MUTATIONS,
  }),
  defineSub({
    name: 'puzzle-catalogue',
    tables: [catalogueLoadTable],
    topicMap: CATALOGUE_LOAD_TOPIC_MAP,
    queries: [catalogueLoadQuery, catalogueSource],
    mutations: NO_BOOT_MUTATIONS,
  }),
  defineSub({
    name: 'game-session',
    tables: [
      ...MULTIPLAYER_TABLES,
      ...GAME_SESSION_SEATS_TABLES,
      lessonCompletions,
    ],
    readsForeign: ['profile', 'spaces'],
    topicMap: {
      ...MULTIPLAYER_TOPIC_MAP,
      ...GAME_SESSION_SEATS_TOPIC_MAP,
      game_lesson_completions: lessonCompletionTopic,
    },
    foreignTopics: MULTIPLAYER_FOREIGN_TOPICS,
    queries: [
      multiplayerSessionQuery,
      multiplayerSpaceQuery,
      gameSessionSeatsQuery,
      myLessonCompletions,
      matchmakingStats,
      ...PROFILE_MATCH_QUERIES,
    ],
    sessionQueries: [
      'chessMultiplayerSession',
      gameSessionSeatsQuery.name,
      myLessonCompletions.name,
    ],
    mutations: NO_BOOT_MUTATIONS,
  }),
  defineSub({
    name: 'billing',
    tables: BILLING_TABLES,
    topicMap: BILLING_TOPIC_MAP,
    sessionQueries: ['mySubscription', 'myCancellationFeedback'],
    queries: BILLING_QUERIES,
    mutations: NO_BOOT_MUTATIONS,
  }),
  defineSub({
    name: 'permissions',
    tables: PERMISSIONS_TABLES,
    topicMap: PERMISSIONS_TOPIC_MAP,
    sessionQueries: ['permissionQuotaLedger'],
    queries: PERMISSIONS_QUERIES,
    mutations: NO_BOOT_MUTATIONS,
  }),
  defineSub({
    name: 'observatory',
    tables: OBSERVATORY_TABLES,
    topicMap: {},
    queries: [onlineNow, liveSession],
    mutations: NO_BOOT_MUTATIONS,
  }),
];

const composed = composeSubs(BOOT_SUBS);

export const SQLITE_HELD_TOPICS = {
  topicMap: composed.topicMap,
  canSubscribe: canSubscribeToTopic,
  dependencies: {
    spaces: ['spaces_users'],
    spaces_users: ['spaces'],
    profile: ['spaces', 'spaces_users'],
    profile_details: [],
    profile_privacy_settings: [],
    profile_activity_posts: [],
    profile_activity_reactions: [],
  },
};

export const APP: typeof FullApp &
  ComposedSubs & {
    readonly sqliteTopicMap: ComposedSubs['topicMap'];
  } = {
  sqliteTopicMap: SQLITE_HELD_TOPICS.topicMap,
  ...composed,
  turnGames: BOOT_TURN_GAMES,
  puzzleContents: BOOT_PUZZLE_CONTENTS,
  surfacedMutationNames: SURFACED_MUTATION_NAMES,
  mutations: Object.assign(
    () => import('./app-subs-mutations').then((mod) => mod.loadAppMutations()),
    { sqliteReplay: true }
  ),
};

export { uploadCatalogueSource } from '@product/puzzle-import-shared/catalogue-source-contracts';
