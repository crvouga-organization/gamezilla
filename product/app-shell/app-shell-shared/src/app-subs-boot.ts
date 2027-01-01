import type { TableDef } from '@platform/db-schema-shared/define-table';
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
import { FEEDBACK_TOPIC_MAP } from '@product/feedback-shared/sub';
import { FRIENDS_QUERIES } from '@product/friends-shared/queries';
import {
  FRIENDS_FOREIGN_TOPICS,
  FRIENDS_TOPIC_MAP,
} from '@product/friends-shared/topic-map';
import { multiplayerSpaceQuery } from '@product/game-matchmaking-shared/multiplayer-space-query';
import { PROFILE_KEPT_QUERIES } from '@product/game-matchmaking-shared/profile-kept-games';
import {
  matchmakingStats,
  PROFILE_MATCH_QUERIES,
} from '@product/game-matchmaking-shared/profile-match-queries';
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
  GAME_SESSION_SEATS_TOPIC_MAP,
  gameSessionSeatsQuery,
} from '@product/game-session-app-module-shared/game-session-seats-query';
import {
  lessonCompletionTopic,
  myLessonCompletions,
} from '@product/game-session-app-module-shared/lesson-completions';
import { multiplayerSessionQuery } from '@product/match-projection-shared/multiplayer-session-query';
import {
  MULTIPLAYER_FOREIGN_TOPICS,
  MULTIPLAYER_TOPIC_MAP,
} from '@product/match-projection-shared/topic-map';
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
  'claimMultiplayerDraw',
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
  'preparedOpponentSearch@v1',
  'renewOpponentSearch',
  'reportMultiplayerOpponent',
  'publishAccessRules',
  'requestPersonalDataExport',
  'resignMultiplayer',
  'reviewReport',
  'sendFriendRequest',
  'setPushQuietHours',
  'setTurnMuted',
  'settleMultiplayerClock',
  'startPuzzleImport',
  'stopFindingChessOpponent',
  'stopPuzzleImport',
  'takeControlAndStopOpponentSearch@v1',
  'takeMultiplayerDeviceControl',
  'takeMultiplayerSeatBack',
  'turnOnPush',
  'withdrawPreparedOpponentSearch@v1',
];

export const GAME_SERVER_MUTATIONS_BEFORE_ACCEPT: ReadonlySet<string> = new Set(
  [
    'findChessOpponent',
    'preparedOpponentSearch@v1',
    'performNotificationAction',
  ]
);

const bootSub = <
  const Name extends string,
  const Tables extends readonly TableDef[],
>(
  name: Name,
  tables: Tables,
  topicMap: SubManifest<Name, Tables>['topicMap'],
  spec: Omit<
    SubManifest<Name, Tables>,
    'name' | 'tables' | 'topicMap' | 'mutations'
  >
): SubManifest<Name, Tables> =>
  defineSub({
    name,
    tables,
    topicMap,
    ...spec,
    mutations: NO_BOOT_MUTATIONS,
  });

const BOOT_SUBS: readonly SubManifest[] = appRoster({
  auth: bootSub('auth', BOOT_TABLES.auth, AUTH_TOPIC_MAP, {
    queries: AUTH_QUERIES,
    sessionQueries: [
      'ownUser',
      'ownDevices',
      'ownAccountDevices',
      'ownExternalAccounts',
    ],
  }),
  'account-privacy': bootSub(
    'account-privacy',
    BOOT_TABLES.accountPrivacy,
    ACCOUNT_PRIVACY_TOPIC_MAP,
    {
      readsForeign: ['auth_account_devices'],
      queries: [
        ownAccountPrivacy,
        downloadPersonalDataExport,
        deletionReceipts,
      ],
      sessionQueries: ['ownAccountPrivacy', 'deletionReceipts'],
    }
  ),
  profile: bootSub('profile', BOOT_TABLES.profile, PROFILE_TOPIC_MAP, {
    queries: PROFILE_QUERIES,
    sessionQueries: ['ownProfile', 'ownProfileDetails', 'ownPrivacySettings'],
  }),
  'client-config': bootSub(
    'client-config',
    BOOT_TABLES.clientConfig,
    CLIENT_CONFIG_TOPIC_MAP,
    { queries: CLIENT_CONFIG_QUERIES, sessionQueries: ['clientConfig'] }
  ),
  spaces: bootSub('spaces', BOOT_TABLES.spaces, SPACES_TOPIC_MAP, {
    queries: SPACE_QUERIES,
    foreignTopics: SPACES_FOREIGN_TOPICS,
    readsForeign: ['friends_friendships'],
    sessionQueries: ['openSpaceSessions', 'mySpaces', 'mySpaceUsers'],
  }),
  friends: bootSub('friends', BOOT_TABLES.friends, FRIENDS_TOPIC_MAP, {
    queries: FRIENDS_QUERIES,
    foreignTopics: FRIENDS_FOREIGN_TOPICS,
    readsForeign: ['profile', 'profile_privacy_settings'],
    sessionQueries: ['friendships', 'friendRequests', 'userBlocks'],
  }),
  notifications: bootSub(
    'notifications',
    BOOT_TABLES.notifications,
    NOTIFICATIONS_TOPIC_MAP,
    { queries: NOTIFICATIONS_QUERIES, sessionQueries: ['notificationsActive'] }
  ),
  'game-puzzle': [
    bootSub('game-puzzle', BOOT_TABLES.gamePuzzle, PUZZLE_TOPIC_MAP, {
      readsForeign: [],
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
      sessionQueries: [
        'chessPuzzleProfile',
        'chessPuzzleFeedSettings',
        'chessPuzzleInteractions',
        'chessPuzzleRatingEvents',
      ],
    }),
  ],
  'puzzle-catalogue': [
    bootSub(
      'puzzle-catalogue',
      BOOT_TABLES.puzzleCatalogue,
      CATALOGUE_LOAD_TOPIC_MAP,
      { queries: [catalogueLoadQuery, catalogueSource] }
    ),
  ],
  'game-session': bootSub(
    'game-session',
    BOOT_TABLES.gameSession,
    {
      ...MULTIPLAYER_TOPIC_MAP,
      ...GAME_SESSION_SEATS_TOPIC_MAP,
      ...FINISHED_SESSIONS_TOPIC_MAP,
      game_lesson_completions: lessonCompletionTopic,
    },
    {
      readsForeign: ['profile', 'spaces'],
      foreignTopics: MULTIPLAYER_FOREIGN_TOPICS,
      queries: [
        multiplayerSessionQuery,
        multiplayerSpaceQuery,
        gameSessionSeatsQuery,
        finishedSessionsQuery,
        myLessonCompletions,
        matchmakingStats,
        ...PROFILE_MATCH_QUERIES,
        ...PROFILE_KEPT_QUERIES,
      ],
      sessionQueries: [
        'chessMultiplayerSession',
        gameSessionSeatsQuery.name,
        myLessonCompletions.name,
      ],
    }
  ),
  billing: bootSub('billing', BOOT_TABLES.billing, BILLING_TOPIC_MAP, {
    queries: BILLING_QUERIES,
    sessionQueries: ['mySubscription', 'myCancellationFeedback'],
  }),
  permissions: bootSub(
    'permissions',
    BOOT_TABLES.permissions,
    PERMISSIONS_TOPIC_MAP,
    {
      queries: PERMISSIONS_QUERIES,
      sessionQueries: ['permissionQuotaLedger', 'permissionRules'],
    }
  ),
  observatory: bootSub(
    'observatory',
    BOOT_TABLES.observatory,
    {},
    {
      queries: [onlineNow, liveSession],
    }
  ),
  feedback: bootSub('feedback', BOOT_TABLES.feedback, FEEDBACK_TOPIC_MAP, {
    queries: [],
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
