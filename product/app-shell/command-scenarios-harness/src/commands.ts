import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { APP } from '@product/app-shell-shared/app-subs';
import { MUTATION_ACTIONS } from '@product/permissions-shared/mutation-actions';
import type { Change } from './database';

const registry = await APP.mutations();

export type Command = {
  readonly name: string;
  readonly right: string;
  readonly schema: unknown;
  readonly isValid: (args: unknown) => boolean;
  readonly needsConnection: boolean;
};

type Schema = (typeof registry)[string]['args'];

const HOLDS_UNSTORABLE_CHAR =
  /(?<!\\)(?:\\\\)*\\u(?:0000|[dD][89a-fA-F][0-9a-fA-F]{2})/;

function isAcceptedBy(schema: Schema, args: unknown): boolean {
  if (HOLDS_UNSTORABLE_CHAR.test(JSON.stringify(args) ?? '')) return false;
  const outcome = schema['~standard'].validate(args);
  assert.ok(!(outcome instanceof Promise), 'arguments are checked at once');
  return outcome.issues === undefined;
}

export const COMMANDS: ReadonlyMap<string, Command> = new Map(
  Object.entries(registry)
    .sort(([one], [other]) => (one < other ? -1 : 1))
    .map(([name, mutation]) => [
      name,
      {
        name,
        right: present(
          MUTATION_ACTIONS[name],
          `the right that ${name} needs, in MUTATION_ACTIONS`
        ),
        schema: mutation.args,
        isValid: (args) => isAcceptedBy(mutation.args, args),
        needsConnection: mutation.requiresOnline === true,
      },
    ])
);

export function commandNamed(name: string): Command {
  return present(COMMANDS.get(name), `a registered command named ${name}`);
}

export type Fields = Readonly<Record<string, unknown>>;

export function fieldsOf(value: unknown): Fields {
  assert.ok(
    typeof value === 'object' && value !== null,
    'a schema definition is an object'
  );
  return Object.fromEntries(Object.entries(value));
}

export function fieldsIn(args: string): Fields {
  const parsed: unknown = JSON.parse(args);
  return typeof parsed === 'object' && parsed !== null ? fieldsOf(parsed) : {};
}

const UNFINISHED: ReadonlySet<unknown> = new Set([
  'accepted',
  'retrying',
  'running',
]);

export const isUnfinished = ({ status }: Fields): boolean =>
  UNFINISHED.has(status);

export const leavesWork = (changes: readonly Change[]): boolean =>
  changes.some(({ table, after }) => {
    if (after === null) return false;
    return table === 'sync_engine_operations'
      ? isUnfinished(after)
      : table === 'outbox_deliveries' && after['processed_at'] === null;
  });

export type Definition = { readonly kind: string; readonly fields: Fields };

export function definitionOf(schema: unknown): Definition {
  assert.ok(
    typeof schema === 'object' && schema !== null && '_zod' in schema,
    'arguments are described by a zod schema'
  );
  const internals = schema._zod;
  assert.ok(
    typeof internals === 'object' && internals !== null && 'def' in internals,
    'a zod schema keeps its definition'
  );
  const fields = fieldsOf(internals.def);
  return { kind: String(fields['type']), fields };
}

export type Hint =
  | { readonly source: 'made here' }
  | { readonly source: 'oneself' }
  | { readonly source: 'uploaded file' }
  | { readonly source: 'user name' }
  | { readonly source: 'stored'; readonly noun: string }
  | { readonly source: 'stored number'; readonly noun: string }
  | { readonly source: 'numbers'; readonly numbers: readonly number[] }
  | { readonly source: 'words'; readonly words: readonly string[] };

const MADE_HERE: Hint = { source: 'made here' };
const ONESELF: Hint = { source: 'oneself' };
const USER_NAME: Hint = { source: 'user name' };
const REVISION: Hint = { source: 'stored number', noun: 'revision' };
const stored = (noun: string): Hint => ({ source: 'stored', noun });
const words = (...known: readonly string[]): Hint => ({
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
    'claimMultiplayerWin',
    'declineMultiplayerDraw',
    'declineMultiplayerRematch',
    'findChessOpponent',
    'findNewChessOpponent',
    'offerMultiplayerDraw',
    'offerMultiplayerRematch',
    'playMultiplayerMove',
    'resignMultiplayer',
    'sendFriendRequest',
    'settleMultiplayerClock',
    'stopFindingChessOpponent',
    'synchronizeLiveMatch',
    'takeMultiplayerSeatBack',
  ],
};

const GAMES_BETWEEN_PEOPLE = [
  'abortMultiplayer',
  'acceptMultiplayerDraw',
  'acceptMultiplayerRematch',
  'chooseMultiplayerSetup',
  'claimMultiplayerWin',
  'declineMultiplayerDraw',
  'declineMultiplayerRematch',
  'dismissMultiplayerResultNotice',
  'findNewChessOpponent',
  'offerMultiplayerDraw',
  'offerMultiplayerRematch',
  'playMultiplayerMove',
  'resignMultiplayer',
  'settleMultiplayerClock',
  'synchronizeLiveMatch',
  'takeMultiplayerSeatBack',
];
const RARELY_GIVEN = /\.(spaceControl|packRevisionId)$/;

const PUSH_KEY = words('zq'.repeat(44).slice(1));
const APP_PAGE = words('https://app.example.test/', 'http://localhost:3000/');
const GAMES = ['chess', 'sokoban', 'connect-four', 'pong', 'no-such-game'];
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

const OTHERS: Readonly<Record<string, Hint>> = {
  'publishMembershipRules.reason': words(
    'Temporary access',
    'Restore settings'
  ),
  'publishMembershipRules.expectedRevision': {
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
  'playMultiplayerMove.uci': words('e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4'),
  'appendPuzzleInteraction.uci': words('e2e4', 'a7a6'),
  'changePuzzleAttempt.command.action': words('up', 'down', 'left', 'right'),
  'findChessOpponent.timeControl': words(
    '3d',
    '5+0',
    'connect-four/5+0',
    'battleship/3d',
    'no-such-time'
  ),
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
  ...Object.entries(OTHERS),
]);

export const isRarelyGiven = (slot: string): boolean => RARELY_GIVEN.test(slot);

export function assertHintsAreUsed(slots: ReadonlySet<string>): void {
  const stale = [...ARGUMENT_HINTS.keys()].filter((slot) => !slots.has(slot));
  assert.ok(
    stale.length === 0,
    `commands.ts names arguments that no command takes: ${stale.join(', ')}`
  );
}
