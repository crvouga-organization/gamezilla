export type Hint =
  | { readonly source: 'made here' }
  | { readonly source: 'oneself' }
  | { readonly source: 'uploaded file' }
  | { readonly source: 'user name' }
  | { readonly source: 'control' }
  | { readonly source: 'stored'; readonly noun: string }
  | { readonly source: 'stored number'; readonly noun: string }
  | { readonly source: 'numbers'; readonly numbers: readonly number[] }
  | { readonly source: 'words'; readonly words: readonly string[] };

const MADE_HERE: Hint = { source: 'made here' };
export const ONESELF: Hint = { source: 'oneself' };
const USER_NAME: Hint = { source: 'user name' };
const REVISION: Hint = { source: 'stored number', noun: 'revision' };
export const stored = (noun: string): Hint => ({ source: 'stored', noun });
export const words = (...known: readonly string[]): Hint => ({
  source: 'words',
  words: known,
});

const NEW_IDS: Readonly<Record<string, readonly string[]>> = {
  spaceId: ['createSpace', 'startSpace'],
  blockId: ['blockUser'],
  interactionId: ['appendPuzzleInteraction'],
  attemptKey: ['ratePuzzleAttempt'],
  id: ['consumeQuota', 'toggleActivityReaction'],
  idempotencyKey: ['consumeQuota'],
  uploadId: ['startPuzzleImport'],
  sourceId: ['startPuzzleImport'],
  documentId: ['createPuzzleContent'],
  puzzleId: ['createPuzzleFromPack'],
  packDraftId: ['createPuzzleFromPack'],
  puzzleDraftId: ['createPuzzleFromPack'],
  draftId: [
    'choosePuzzleContentDraft',
    'createPuzzleContent',
    'editPuzzlePack',
    'savePuzzleContentDraft',
  ],
  attemptId: [
    'restartPuzzleAttempt',
    'startPuzzleAttempt',
    'startPuzzlePlaytest',
  ],
  continuationId: ['choosePuzzleContinuation'],
  positionId: [
    'changePuzzleAttempt',
    'restartPuzzleAttempt',
    'startPuzzleAttempt',
    'startPuzzlePlaytest',
  ],
  requestId: [
    'abortMultiplayer',
    'acceptMultiplayerDraw',
    'acceptMultiplayerRematch',
    'chooseMultiplayerSetup',
    'claimMultiplayerDraw',
    'claimMultiplayerWin',
    'declineMultiplayerDraw',
    'declineMultiplayerRematch',
    'findChessOpponent',
    'findNewChessOpponent',
    'offerMultiplayerDraw',
    'offerMultiplayerRematch',
    'playMultiplayerMove',
    'preparedOpponentSearch@v1',
    'resignMultiplayer',
    'sendFriendRequest',
    'settleMultiplayerClock',
    'stopFindingChessOpponent',
    'synchronizeLiveMatch',
    'takeControlAndStopOpponentSearch@v1',
    'takeMultiplayerSeatBack',
    'withdrawPreparedOpponentSearch@v1',
  ],
};

const PLAYED_FROM_A_SPACE = [
  'abortMultiplayer',
  'acceptMultiplayerDraw',
  'acceptMultiplayerRematch',
  'chooseMultiplayerSetup',
  'claimMultiplayerDraw',
  'claimMultiplayerWin',
  'declineMultiplayerDraw',
  'declineMultiplayerRematch',
  'findNewChessOpponent',
  'offerMultiplayerDraw',
  'offerMultiplayerRematch',
  'playMultiplayerMove',
  'preparedOpponentSearch@v1',
  'resignMultiplayer',
  'settleMultiplayerClock',
  'takeMultiplayerSeatBack',
];
const GAMES_BETWEEN_PEOPLE = [
  ...PLAYED_FROM_A_SPACE,
  'dismissMultiplayerResultNotice',
  'reportMultiplayerOpponent',
  'synchronizeLiveMatch',
];
const ASKED_BY_A_HOST = [
  ...PLAYED_FROM_A_SPACE,
  'findChessOpponent',
  'stopFindingChessOpponent',
  'withdrawPreparedOpponentSearch@v1',
];
const RARELY_GIVEN = /\.packRevisionId$/;

const PUSH_KEY = words('zq'.repeat(44).slice(1));
const APP_PAGE = words('https://app.example.test/', 'http://localhost:3000/');
export const GAMES = [
  'chess',
  'sokoban',
  'connect-four',
  'pong',
  'no-such-game',
];
const WHOLE_FLEET =
  'fleet:carrier@c3h;battleship@d4h;cruiser@i4v;submarine@j4v;destroyer@b4v';
const FEED_SETTINGS = JSON.stringify({
  mode: 'auto',
  customRating: 1500,
  autoOffset: 0,
  themes: [],
  historyFilter: 'any',
  autoAdvance: 'off',
  notation: '',
});

const MATCH_CLOCKS = words(
  '3d',
  '5+0',
  'connect-four/5+0',
  'battleship/3d',
  'no-such-time'
);

const OTHERS: Readonly<Record<string, Hint>> = {
  'updateProfileAppearance.board.key': words('chess:theme', 'chess:pieces'),
  'publishAccessRules.reason': words('Temporary access', 'Restore settings'),
  'publishAccessRules.expectedRevision': {
    source: 'numbers',
    numbers: [0, 1, 2],
  },
  'applyEnsuredUsername.username': USER_NAME,
  'claimUsername.username': USER_NAME,
  'ensureProfile.username': USER_NAME,
  'uploadCatalogueSource.file': { source: 'uploaded file' },
  'playMultiplayerMove.revision': REVISION,
  'appendPuzzleInteraction.ownerId': ONESELF,
  'ratePuzzleAttempt.ownerId': ONESELF,
  'ratePuzzleAttempt.scorePermille': {
    source: 'numbers',
    numbers: [0, 500, 1_000],
  },
  'observatory.watchLiveSession.sessionId': stored('live_session_id'),
  'changePuzzleAttempt.parentId': stored('position_id'),
  'choosePuzzleContentDraft.expectedDraftId': stored('working_draft_id'),
  'savePuzzleContentDraft.parentId': stored('draft_id'),
  'editPuzzlePack.parentId': stored('draft_id'),
  'createPuzzleFromPack.parentId': stored('draft_id'),
  'createPuzzleFromPack.packId': stored('pack_document_id'),
  'editPuzzlePack.documentId': stored('pack_document_id'),
  'editPuzzlePack.edit.puzzleId': stored('document_id'),
  'editPuzzlePack.edit.beforeId': stored('document_id'),
  'blockUser.target.contentId': stored('target_id'),
  'createPuzzleContent.body.definition': stored('definition'),
  'savePuzzleContentDraft.body.definition': stored('definition'),
  'noteGameSessionSeats.people.*': stored('user_id'),
  'performNotificationAction.actionId': words('accept', 'decline'),
  'playMultiplayerMove.uci': words(
    'g1f3',
    'b8c6',
    'f1c4',
    'g8f6',
    'd2d3',
    'd7d6',
    'e2e4',
    'e7e5'
  ),
  'appendPuzzleInteraction.uci': words('e2e4', 'a7a6'),
  'changePuzzleAttempt.command.action': words('up', 'down', 'left', 'right'),
  'findChessOpponent.timeControl': MATCH_CLOCKS,
  'preparedOpponentSearch@v1.timeControl': MATCH_CLOCKS,
  'takeControlAndStopOpponentSearch@v1.spaceControl.clientId': MADE_HERE,
  'takeControlAndStopOpponentSearch@v1.spaceControl.token': MADE_HERE,
  'withdrawPreparedOpponentSearch@v1.pendingFind': MADE_HERE,
  'chooseMultiplayerSetup.setup': words(WHOLE_FLEET, 'fleet:carrier@a1h'),
  'createPuzzleContent.gameId': words(
    'sokoban',
    'sokoban',
    'sokoban',
    'chess',
    'no-such-game'
  ),
  'completeGameLesson.game': words(...GAMES),
  'resetGameLessonProgress.game': words(...GAMES),
  'completeGameLesson.lesson': words('opening', 'middle', 'ending'),
  'savePuzzleFeedSettings.config': words(FEED_SETTINGS),
  'savePuzzleFeedSettings.namespace': words('', 'sokoban/'),
  'startPuzzleImport.namespace': words('', 'sokoban/'),
  'startPuzzleImport.source': words('lichess'),
  'stopPuzzleImport.uploadId': stored('source_etag'),
  'uploadCatalogueSource.key': words('lichess'),
  'startCheckout.returnUrl': APP_PAGE,
  'openBillingPortal.returnUrl': APP_PAGE,
  'confirmCheckoutReturn.provider': words('stripe', 'no-such-provider'),
  'markNotificationRead.raisedAt': words('2026-01-01T00:00:00.000Z'),
  'setPushQuietHours.zone': words('UTC', 'America/Phoenix'),
  'turnOnPush.endpoint': words(
    'https://fcm.googleapis.com/fcm/send/zq',
    'https://web.push.apple.com/zq'
  ),
  'turnOnPush.messageKey': PUSH_KEY,
  'turnOnPush.messageSecret': words('zq'.repeat(11)),
  'turnOnPush.serverKey': PUSH_KEY,
};

export const ARGUMENT_HINTS: ReadonlyMap<string, Hint> = new Map([
  ...Object.entries(NEW_IDS).flatMap(([field, commands]) =>
    commands.map((command) => [`${command}.${field}`, MADE_HERE] as const)
  ),
  ...GAMES_BETWEEN_PEOPLE.map(
    (command) => [`${command}.gameId`, stored('multiplayer_game_id')] as const
  ),
  ...ASKED_BY_A_HOST.map(
    (command) => [`${command}.spaceId`, stored('hosted_space_id')] as const
  ),
  ...ASKED_BY_A_HOST.map(
    (command) => [`${command}.spaceControl`, { source: 'control' }] as const
  ),
  ...Object.entries(OTHERS),
]);

export const isRarelyGiven = (slot: string): boolean => RARELY_GIVEN.test(slot);
