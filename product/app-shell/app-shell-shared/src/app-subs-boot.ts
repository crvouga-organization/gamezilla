import { ownAccountPrivacy } from '@product/account-privacy-shared/account-privacy-query';
import { deletionReceipts } from '@product/account-privacy-shared/deletion-receipts-query';
import { downloadPersonalDataExport } from '@product/account-privacy-shared/download-personal-data-export-query';
import { ACCOUNT_PRIVACY_TOPIC_MAP } from '@product/account-privacy-shared/topic-map';
import { CLIENT_CONFIG_QUERIES } from '@product/app-config-shared/client-config-query';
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
import { AUTH_TOPIC_MAP } from '@product/auth-shared/topic-map';
import { BILLING_QUERIES } from '@product/billing-shared/queries';
import { BILLING_TOPIC_MAP } from '@product/billing-shared/topic-map';
import { FRIENDS_QUERIES } from '@product/friends-shared/queries';
import {
  FRIENDS_FOREIGN_TOPICS,
  FRIENDS_TOPIC_MAP,
} from '@product/friends-shared/topic-map';
import { multiplayerSessionQuery } from '@product/game-matchmaking-shared/multiplayer-session-query';
import { multiplayerSpaceQuery } from '@product/game-matchmaking-shared/multiplayer-space-query';
import {
  matchmakingStats,
  PROFILE_MATCH_QUERIES,
} from '@product/game-matchmaking-shared/profile-match-queries';
import {
  MULTIPLAYER_FOREIGN_TOPICS,
  MULTIPLAYER_TOPIC_MAP,
} from '@product/game-matchmaking-shared/topic-map';
import { puzzleFeedByIdQuery } from '@product/game-puzzle-shared/by-id-query';
import { CONTENT_QUERIES } from '@product/game-puzzle-shared/content-query-registry';
import { puzzleFeedInteractionsQuery } from '@product/game-puzzle-shared/interactions-query';
import {
  puzzleFeedNearestQuery,
  puzzleFeedPoolQuery,
} from '@product/game-puzzle-shared/pool-query';
import {
  puzzleFeedProfileQuery,
  puzzleFeedSettingsQuery,
} from '@product/game-puzzle-shared/profile-query';
import { PUZZLE_TOPIC_MAP } from '@product/game-puzzle-shared/puzzle-topic-map';
import { puzzleFeedRatingEventsQuery } from '@product/game-puzzle-shared/rating-events-query';
import {
  FINISHED_SESSIONS_TOPIC_MAP,
  finishedSessionsQuery,
} from '@product/game-session-app-module-shared/finished-sessions-query';
import {
  gameControlTopic,
  myGameControls,
} from '@product/game-session-app-module-shared/game-controls';
import {
  GAME_SESSION_SEATS_TOPIC_MAP,
  gameSessionSeatsQuery,
} from '@product/game-session-app-module-shared/game-session-seats-query';
import {
  lessonCompletionTopic,
  myLessonCompletions,
} from '@product/game-session-app-module-shared/lesson-completions';
import { NOTIFICATIONS_QUERIES } from '@product/notifications-shared/notifications-active-query';
import { NOTIFICATIONS_TOPIC_MAP } from '@product/notifications-shared/topic-map';
import { liveSession } from '@product/observatory-shared/live-session-query';
import { onlineNow } from '@product/observatory-shared/online-now-query';
import {
  PERMISSIONS_QUERIES,
  PERMISSIONS_TOPIC_MAP,
} from '@product/permissions-shared/queries';
import { PROFILE_QUERIES } from '@product/profile-shared/queries';
import { PROFILE_TOPIC_MAP } from '@product/profile-shared/topic-map';
import { catalogueLoadQuery } from '@product/puzzle-import-shared/catalogue-load-query';
import { CATALOGUE_LOAD_TOPIC_MAP } from '@product/puzzle-import-shared/catalogue-load-topic-map';
import { catalogueSource } from '@product/puzzle-import-shared/catalogue-source-contracts';
import { SPACE_QUERIES } from '@product/spaces-shared/queries';
import {
  SPACES_FOREIGN_TOPICS,
  SPACES_TOPIC_MAP,
} from '@product/spaces-shared/topic-map';
import type { APP as FullApp } from './app-subs';
import {
  BOOT_PUZZLE_PACKS_CATALOG,
  BOOT_TURN_GAMES,
} from './boot-game-plugins';
import { BOOT_TABLES } from './boot-tables';
import { appRoster } from './sub-roster';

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
  'renewOpponentSearch',
  'publishAccessRules',
  'requestPersonalDataExport',
  'resignMultiplayer',
  'reviewReport',
  'sendFriendRequest',
  'settleMultiplayerClock',
  'startPuzzleImport',
  'stopFindingChessOpponent',
  'stopPuzzleImport',
  'takeMultiplayerSeatBack',
  'turnOnPush',
];

export const GAME_SERVER_MUTATIONS_BEFORE_ACCEPT: ReadonlySet<string> = new Set(
  ['findChessOpponent', 'performNotificationAction']
);

const BOOT_SUBS: readonly SubManifest[] = appRoster({
  auth: defineSub({
    name: 'auth',
    tables: BOOT_TABLES.auth,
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
  'account-privacy': defineSub({
    name: 'account-privacy',
    tables: BOOT_TABLES.accountPrivacy,
    topicMap: ACCOUNT_PRIVACY_TOPIC_MAP,
    readsForeign: ['auth_account_devices'],
    queries: [ownAccountPrivacy, downloadPersonalDataExport, deletionReceipts],
    sessionQueries: ['ownAccountPrivacy', 'deletionReceipts'],
    mutations: NO_BOOT_MUTATIONS,
  }),
  profile: defineSub({
    name: 'profile',
    tables: BOOT_TABLES.profile,
    topicMap: PROFILE_TOPIC_MAP,
    sessionQueries: ['ownProfile', 'ownProfileDetails', 'ownPrivacySettings'],
    queries: PROFILE_QUERIES,
    mutations: NO_BOOT_MUTATIONS,
  }),
  'client-config': defineSub({
    name: 'client-config',
    tables: BOOT_TABLES.clientConfig,
    topicMap: CLIENT_CONFIG_TOPIC_MAP,
    sessionQueries: ['clientConfig'],
    queries: CLIENT_CONFIG_QUERIES,
    mutations: NO_BOOT_MUTATIONS,
  }),
  spaces: defineSub({
    name: 'spaces',
    tables: BOOT_TABLES.spaces,
    topicMap: SPACES_TOPIC_MAP,
    foreignTopics: SPACES_FOREIGN_TOPICS,
    readsForeign: ['friends_friendships'],
    sessionQueries: ['openSpaceSessions', 'mySpaces', 'mySpaceUsers'],
    queries: SPACE_QUERIES,
    mutations: NO_BOOT_MUTATIONS,
  }),
  friends: defineSub({
    name: 'friends',
    tables: BOOT_TABLES.friends,
    topicMap: FRIENDS_TOPIC_MAP,
    foreignTopics: FRIENDS_FOREIGN_TOPICS,
    readsForeign: ['profile', 'profile_privacy_settings'],
    sessionQueries: ['friendships', 'friendRequests', 'userBlocks'],
    queries: FRIENDS_QUERIES,
    mutations: NO_BOOT_MUTATIONS,
  }),
  notifications: defineSub({
    name: 'notifications',
    tables: BOOT_TABLES.notifications,
    topicMap: NOTIFICATIONS_TOPIC_MAP,
    sessionQueries: ['notificationsActive'],
    queries: NOTIFICATIONS_QUERIES,
    mutations: NO_BOOT_MUTATIONS,
  }),
  'game-puzzle': [
    defineSub({
      name: 'game-puzzle',
      tables: BOOT_TABLES.gamePuzzle,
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
        puzzleFeedProfileQuery,
        puzzleFeedSettingsQuery,
        puzzleFeedInteractionsQuery,
        puzzleFeedRatingEventsQuery,
        puzzleFeedPoolQuery,
        puzzleFeedNearestQuery,
        puzzleFeedByIdQuery,
      ],
      mutations: NO_BOOT_MUTATIONS,
    }),
  ],
  'puzzle-catalogue': [
    defineSub({
      name: 'puzzle-catalogue',
      tables: BOOT_TABLES.puzzleCatalogue,
      topicMap: CATALOGUE_LOAD_TOPIC_MAP,
      queries: [catalogueLoadQuery, catalogueSource],
      mutations: NO_BOOT_MUTATIONS,
    }),
  ],
  'game-session': defineSub({
    name: 'game-session',
    tables: BOOT_TABLES.gameSession,
    readsForeign: ['profile', 'spaces'],
    topicMap: {
      ...MULTIPLAYER_TOPIC_MAP,
      ...GAME_SESSION_SEATS_TOPIC_MAP,
      ...FINISHED_SESSIONS_TOPIC_MAP,
      game_controls: gameControlTopic,
      game_lesson_completions: lessonCompletionTopic,
    },
    foreignTopics: MULTIPLAYER_FOREIGN_TOPICS,
    queries: [
      multiplayerSessionQuery,
      multiplayerSpaceQuery,
      gameSessionSeatsQuery,
      finishedSessionsQuery,
      myGameControls,
      myLessonCompletions,
      matchmakingStats,
      ...PROFILE_MATCH_QUERIES,
    ],
    sessionQueries: [
      'chessMultiplayerSession',
      gameSessionSeatsQuery.name,
      myGameControls.name,
      myLessonCompletions.name,
    ],
    mutations: NO_BOOT_MUTATIONS,
  }),
  billing: defineSub({
    name: 'billing',
    tables: BOOT_TABLES.billing,
    topicMap: BILLING_TOPIC_MAP,
    sessionQueries: ['mySubscription', 'myCancellationFeedback'],
    queries: BILLING_QUERIES,
    mutations: NO_BOOT_MUTATIONS,
  }),
  permissions: defineSub({
    name: 'permissions',
    tables: BOOT_TABLES.permissions,
    topicMap: PERMISSIONS_TOPIC_MAP,
    sessionQueries: ['permissionQuotaLedger', 'permissionRules'],
    queries: PERMISSIONS_QUERIES,
    mutations: NO_BOOT_MUTATIONS,
  }),
  observatory: defineSub({
    name: 'observatory',
    tables: BOOT_TABLES.observatory,
    topicMap: {},
    queries: [onlineNow, liveSession],
    mutations: NO_BOOT_MUTATIONS,
  }),
});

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
  puzzlePacksCatalog: BOOT_PUZZLE_PACKS_CATALOG,
  surfacedMutationNames: SURFACED_MUTATION_NAMES,
  mutations: Object.assign(
    () => import('./app-subs-mutations').then((mod) => mod.loadAppMutations()),
    {
      sqliteReplay: true,
      sqliteSchema: composed.schema,
      sqliteCache: composed.tableNames,
    }
  ),
};

export { uploadCatalogueSource } from '@product/puzzle-import-shared/catalogue-source-contracts';
