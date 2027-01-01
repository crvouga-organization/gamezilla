import { present } from '@platform/assert-shared/present';
import { LANGUAGE_CHOICES } from '@product/app-module-shared/language';
import type { Contents, Row } from '@product/command-contents-harness/database';
import type { Device } from '@product/command-contents-harness/people';
import { MODERATOR, NOBODY } from '@product/command-contents-harness/people';
import { accessFromSnapshot } from '@product/permissions-shared/access-snapshot';
import { decideGrant } from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { Fields } from './commands';
import { COMMANDS, commandNamed } from './commands';

type Crowd =
  | 'everybody'
  | 'people with an account'
  | 'people with an account and no subscription'
  | 'the team';

type Right = {
  readonly crowd: Crowd;
  readonly basis: string;
  readonly commands: readonly string[];
  readonly strangersHear?: 'not_granted';
  readonly needsRecentProof?: true;
};

const ACCESS = 'product/billing/specs/access.dmn';
const PRIVACY = 'product/profile/specs/privacy-access.dmn';
const PUZZLE_CONTENT = 'product/puzzles/specs/puzzle-content-access.dmn';
const SPACE_ROLES = 'product/spaces/specs/space-roles.dmn';
const REQUEST_ROLES = 'product/friends/specs/friend-request-roles.dmn';

export const LEAVING = 'confirmAccountDeletion';

const everybody = (...commands: readonly string[]): Right => ({
  crowd: 'everybody',
  basis: ACCESS,
  commands,
});

const withAnAccount = (...commands: readonly string[]): Right => ({
  crowd: 'people with an account',
  basis: ACCESS,
  commands,
});

export const RIGHTS: Readonly<Record<string, Right>> = {
  public: everybody(
    'addSpaceUser',
    'applyEnsuredUsername',
    'changePuzzleAttempt',
    'choosePuzzleContentDraft',
    'choosePuzzleContinuation',
    'closeEndedOpenSessions',
    'closeStoppedOpenSessions',
    'completeGameLesson',
    'createPuzzleFromPack',
    'editPuzzlePack',
    'endSpace',
    'ensureDevice',
    'ensureProfile',
    'leaveSpace',
    'markSpaceJoinAnnounced',
    'noteGameSessionSeats',
    'publishPuzzleContent',
    'removeSpaceUser',
    'renameSpace',
    'resetGameLessonProgress',
    'restartPuzzleAttempt',
    'savePuzzleContentDraft',
    'startPuzzlePlaytest',
    'stopSpace',
    'validatePuzzleContentDraft',
    'withdrawPuzzleContent'
  ),
  quota: everybody('consumeQuota'),
  'profile:edit': everybody(
    'claimUsername',
    'patchAvatar',
    'updatePrivacySettings',
    'updateProfileDetails',
    'updateProfileAppearance'
  ),
  'puzzles:play': everybody(
    'appendPuzzleInteraction',
    'ratePuzzleAttempt',
    'startPuzzleAttempt'
  ),
  'puzzles:create-content': {
    crowd: 'everybody',
    basis: PUZZLE_CONTENT,
    commands: ['createPuzzleContent'],
  },
  'matchmaking:use': everybody(
    'findChessOpponent',
    'findNewChessOpponent',
    'preparedOpponentSearch@v1',
    'renewOpponentSearch',
    'takeMultiplayerDeviceControl'
  ),
  'matchmaking:stop': everybody(
    'stopFindingChessOpponent',
    'takeControlAndStopOpponentSearch@v1',
    'withdrawPreparedOpponentSearch@v1'
  ),
  'chess:multiplayer-play': everybody(
    'abortMultiplayer',
    'acceptMultiplayerDraw',
    'acceptMultiplayerRematch',
    'chooseMultiplayerSetup',
    'declineMultiplayerDraw',
    'declineMultiplayerRematch',
    'offerMultiplayerDraw',
    'offerMultiplayerRematch',
    'playMultiplayerMove',
    'reportMultiplayerOpponent',
    'settleMultiplayerClock',
    'synchronizeLiveMatch'
  ),
  'chess:multiplayer-resign': everybody('resignMultiplayer'),
  'spaces:start': everybody('createSpace', 'startSpace'),
  'spaces:join': everybody('joinSpace'),
  'profile:react': withAnAccount('toggleActivityReaction'),
  'profile:delete-account': {
    crowd: 'people with an account',
    basis: PRIVACY,
    needsRecentProof: true,
    commands: [LEAVING],
  },
  'profile:export-data': {
    crowd: 'people with an account',
    basis: PRIVACY,
    needsRecentProof: true,
    commands: ['requestPersonalDataExport'],
  },
  'billing:manage': withAnAccount(
    'confirmCheckoutReturn',
    'openBillingPortal',
    'refreshSubscription',
    'shareCancellationFeedback'
  ),
  'billing:subscribe': {
    crowd: 'people with an account and no subscription',
    basis: ACCESS,
    commands: ['startCheckout'],
  },
  'friends:use': withAnAccount(
    'acceptFriendRequest',
    'blockUser',
    'cancelFriendRequest',
    'declineFriendRequest',
    'removeFriend',
    'sendFriendRequest',
    'unblockUser'
  ),
  'notifications:receive': withAnAccount(
    'archiveNotification',
    'dismissMultiplayerResultNotice',
    'dismissNotification',
    'markAllNotificationsRead',
    'markNotificationRead',
    'performNotificationAction',
    'setPushQuietHours',
    'setTurnMuted',
    'turnOffPush',
    'turnOnPush'
  ),
  'puzzles:customize-feed': withAnAccount('savePuzzleFeedSettings'),
  'puzzles:manage': {
    crowd: 'the team',
    basis: 'product/play/specs/puzzle-management-access.dmn',
    commands: [
      'startPuzzleImport',
      'stopPuzzleImport',
      'uploadCatalogueSource',
    ],
  },
  'observatory:watch': {
    crowd: 'the team',
    strangersHear: 'not_granted',
    basis: 'product/observatory/specs/observatory-access.dmn',
    commands: ['observatory.watchLiveSession'],
  },
  'admin:access': {
    crowd: 'the team',
    basis: 'product/friends/specs/report-player.feature',
    commands: ['reviewReport', 'publishAccessRules'],
  },
};

const SUBSCRIBER = 'ben';

const BELONGS_TO: Readonly<Record<Crowd, (device: Device) => boolean>> = {
  everybody: ({ name }) => name !== NOBODY,
  'people with an account': ({ hasAccount }) => hasAccount,
  'people with an account and no subscription': ({ hasAccount, person }) =>
    hasAccount && person !== SUBSCRIBER,
  'the team': ({ person }) => person === MODERATOR,
};

const RIGHT_BY_COMMAND: ReadonlyMap<string, string> = new Map(
  Object.entries(RIGHTS).flatMap(([right, { commands }]) =>
    commands.map((command) => [commandNamed(command).name, right])
  )
);

export function rightFor(command: string): Right & { readonly name: string } {
  const name = RIGHT_BY_COMMAND.get(command) ?? commandNamed(command).right;
  const right = present(
    RIGHTS[name],
    `who has the right "${name}", which ${command} needs: add it to RIGHTS in rights.ts with the decision table that says so`
  );
  return { ...right, name };
}

for (const name of COMMANDS.keys()) rightFor(name);

export function hasRight(device: Device, command: string): boolean {
  return BELONGS_TO[rightFor(command).crowd](device);
}

export type Asked = {
  readonly nowMs: number;
  readonly before: Contents;
  readonly after?: Contents;
  readonly device: Device;
  readonly command: string;
  readonly args: Fields;
  readonly isGone: boolean;
  readonly proofAgesMs: readonly number[];
};

type Belongs = 'theirs' | 'not theirs' | 'open';

type Role = {
  readonly named: string;
  readonly refusal: string;
  readonly basis: string;
  readonly belongs: (asked: Asked) => Belongs;
};

const ENDED_AT = ['deleted_at', 'stopped_at', 'ended_at'] as const;
const ANSWERED = /^(accepted|account_deleted|cancelled|declined)$/;

const isOver = (row: Row): boolean =>
  ENDED_AT.some((column) => (row[column] ?? null) !== null) ||
  ANSWERED.test(String(row['status']));

function ownedBy(
  { before, device, args }: Asked,
  {
    table,
    argument,
    owners,
  }: {
    readonly table: string;
    readonly argument: string;
    readonly owners: readonly string[];
  }
): Belongs {
  const row = before.get(table)?.get(String(args[argument]));
  if (row === undefined || isOver(row)) return 'open';
  return owners.some((column) => row[column] === device.member)
    ? 'theirs'
    : 'not theirs';
}

const byTheHost: Role = {
  named: 'the host of the space',
  refusal: 'SPACE_PERMISSION_DENIED',
  basis: SPACE_ROLES,
  belongs: (asked) =>
    ownedBy(asked, {
      table: 'spaces',
      argument: 'spaceId',
      owners: ['host_member_id', 'host_account_id'],
    }),
};

const bySomebodyInIt: Role = {
  ...byTheHost,
  named: 'somebody in the space',
  belongs: (asked) => {
    const { before, device, args } = asked;
    const seats = [...(before.get('spaces_users')?.values() ?? [])];
    const isIn = seats.some(
      (seat) =>
        seat['space_id'] === args['spaceId'] &&
        seat['user_id'] === device.member &&
        seat['joined'] === true &&
        seat['deleted_at'] === null
    );
    const hosted = byTheHost.belongs(asked);
    return hosted === 'not theirs' && isIn ? 'theirs' : hosted;
  },
};

const byTheHostIfForASpace: Role = {
  ...byTheHost,
  named: 'the host, when it is for a space',
  refusal: 'not_granted',
  belongs: (asked) =>
    typeof asked.args['spaceId'] === 'string'
      ? byTheHost.belongs(asked)
      : 'theirs',
};

const ofTheRequest = (named: string, owner: string): Role => ({
  named,
  refusal: 'FRIENDS_FORBIDDEN',
  basis: REQUEST_ROLES,
  belongs: (asked) =>
    ownedBy(asked, {
      table: 'friends_requests',
      argument: 'requestId',
      owners: [owner],
    }),
});

const byTheReceiver = ofTheRequest(
  'the person who received the request',
  'to_user_id'
);

const byWhoWasTold: Role = {
  named: 'the person who was told',
  refusal: 'NOTIFICATIONS_NOT_FOUND',
  basis: 'product/friends/specs/inbox-items.feature',
  belongs: (asked) =>
    ownedBy(asked, {
      table: 'notifications',
      argument: 'notificationId',
      owners: ['user_id'],
    }),
};

const byAPlayer: Role = {
  named: 'a player of the game',
  refusal: 'CHESS_MATCHED_ONLY',
  basis: 'product/play/specs/matched-game-ownership.feature',
  belongs: (asked) =>
    ownedBy(asked, {
      table: 'chess_multiplayer_games',
      argument: 'gameId',
      owners: ['white_id', 'black_id', 'red_id', 'blue_id'],
    }),
};

const ownWork = (table: string, argument: string): Role => ({
  named: 'the person whose work it is',
  refusal: 'not_granted',
  basis: PUZZLE_CONTENT,
  belongs: (asked) => ownedBy(asked, { table, argument, owners: ['owner_id'] }),
});

const ownDocument = ownWork('puzzle_content_documents', 'documentId');
const ownAttempt = ownWork('puzzle_content_attempts', 'attemptId');
const ownPlaytest = ownWork('puzzle_content_attempts', 'playtestAttemptId');

const ownDocumentAndPlaytest: Role = {
  ...ownDocument,
  belongs: (asked) => {
    const document = ownDocument.belongs(asked);
    const isShown = 'playtestAttemptId' in asked.args;
    return isShown &&
      document === 'theirs' &&
      ownPlaytest.belongs(asked) !== 'theirs'
      ? 'open'
      : document;
  },
};

const ownActivity: Role = {
  named: 'the person whose activity it is',
  refusal: 'CHESS_WRITE_DENIED',
  basis: PUZZLE_CONTENT,
  belongs: ({ device, args }) =>
    args['ownerId'] === device.member ? 'theirs' : 'not theirs',
};

export const ROLES: Readonly<Record<string, Role>> = {
  updateProfileAppearance: {
    named:
      'someone choosing a language or board, restoring defaults or granted the requested appearance',
    refusal: 'not_granted',
    basis: 'product/profile/specs/profile-appearance.dmn',
    belongs: ({ before, device, args, nowMs }) => {
      if ('language' in args)
        return Object.keys(args).length === 1 &&
          LANGUAGE_CHOICES.some((choice) => choice === args['language'])
          ? 'theirs'
          : 'not theirs';
      if (
        'board' in args ||
        args['showBadge'] === false ||
        args['pet'] === null
      )
        return 'theirs';
      const accountId = device.hasAccount ? device.member : null;
      const decision = decideGrant({
        ...accessFromSnapshot(before, accountId, nowMs),
        actorId: device.member,
        key:
          args['showBadge'] === true
            ? PERMISSION.profileShowBadge
            : PERMISSION.profileCustomizePet,
      });
      return decision.allowed ? 'theirs' : 'not theirs';
    },
  },
  renameSpace: byTheHost,
  stopSpace: byTheHost,
  endSpace: byTheHost,
  addSpaceUser: byTheHost,
  removeSpaceUser: byTheHost,
  leaveSpace: bySomebodyInIt,
  findChessOpponent: byTheHostIfForASpace,
  findNewChessOpponent: byTheHostIfForASpace,
  'preparedOpponentSearch@v1': byTheHostIfForASpace,
  acceptFriendRequest: byTheReceiver,
  declineFriendRequest: byTheReceiver,
  cancelFriendRequest: ofTheRequest(
    'the person who sent the request',
    'from_user_id'
  ),
  markNotificationRead: byWhoWasTold,
  setTurnMuted: byWhoWasTold,
  archiveNotification: byWhoWasTold,
  dismissNotification: byWhoWasTold,
  performNotificationAction: byWhoWasTold,
  abortMultiplayer: byAPlayer,
  acceptMultiplayerDraw: byAPlayer,
  acceptMultiplayerRematch: byAPlayer,
  chooseMultiplayerSetup: byAPlayer,
  declineMultiplayerDraw: byAPlayer,
  declineMultiplayerRematch: byAPlayer,
  offerMultiplayerDraw: byAPlayer,
  offerMultiplayerRematch: byAPlayer,
  playMultiplayerMove: byAPlayer,
  resignMultiplayer: byAPlayer,
  settleMultiplayerClock: byAPlayer,
  synchronizeLiveMatch: byAPlayer,
  choosePuzzleContentDraft: ownDocument,
  editPuzzlePack: ownDocument,
  publishPuzzleContent: ownDocumentAndPlaytest,
  savePuzzleContentDraft: ownDocument,
  startPuzzlePlaytest: ownDocument,
  validatePuzzleContentDraft: ownDocumentAndPlaytest,
  withdrawPuzzleContent: ownDocument,
  createPuzzleFromPack: ownWork('puzzle_content_documents', 'packId'),
  changePuzzleAttempt: ownAttempt,
  choosePuzzleContinuation: ownAttempt,
  restartPuzzleAttempt: ownWork('puzzle_content_attempts', 'earlierAttemptId'),
  appendPuzzleInteraction: ownActivity,
  ratePuzzleAttempt: ownActivity,
};

for (const name of Object.keys(ROLES)) commandNamed(name);

const ACCOUNT_NEEDED = 'requires_account';
const NOT_GRANTED = 'not_granted';
const PROOF_NEEDED = 'requires_recent_proof';
const PROOF_LASTS_MS = 10 * 60_000;

export type Decision = {
  readonly rule: 'account' | 'right' | 'proof' | 'role';
  readonly answer: 'yes' | 'no' | 'open';
  readonly who: string;
  readonly refusals: readonly string[];
};

function hasProof({ command, proofAgesMs }: Asked): Belongs {
  if (rightFor(command).needsRecentProof !== true) return 'theirs';
  const recent = proofAgesMs.filter((age) => age >= 0 && age < PROOF_LASTS_MS);
  if (recent.length === proofAgesMs.length) return 'theirs';
  return recent.length === 0 ? 'not theirs' : 'open';
}

function decisionByRole(asked: Asked): Decision {
  const role = ROLES[asked.command];
  const belongs = role?.belongs(asked) ?? 'theirs';
  const staysTheirs =
    belongs === 'theirs' &&
    (asked.after === undefined ||
      role === undefined ||
      role.belongs({ ...asked, before: asked.after }) === 'theirs');
  const answer = { theirs: 'yes', 'not theirs': 'no', open: 'open' } as const;
  return {
    rule: 'role',
    answer: answer[belongs],
    who: `only ${role?.named ?? 'somebody with the right'}`,
    refusals:
      belongs === 'theirs'
        ? [
            ACCOUNT_NEEDED,
            NOT_GRANTED,
            PROOF_NEEDED,
            ...(role !== undefined && staysTheirs ? [role.refusal] : []),
          ]
        : [],
  };
}

export function decisionOn(asked: Asked): Decision {
  const { device, command, isGone } = asked;
  if (isGone || device.name === NOBODY)
    return {
      rule: 'account',
      answer: 'no',
      who: 'only somebody whom the server knows',
      refusals: [],
    };
  const { crowd, strangersHear = ACCOUNT_NEEDED } = rightFor(command);
  if (!hasRight(device, command))
    return {
      rule: 'right',
      answer: 'no',
      who: `only ${crowd}`,
      refusals: [device.hasAccount ? NOT_GRANTED : strangersHear],
    };
  const proof = hasProof(asked);
  if (proof === 'theirs') return decisionByRole(asked);
  return {
    rule: 'proof',
    answer: proof === 'open' ? 'open' : 'no',
    who: 'only somebody who signed in less than ten minutes ago',
    refusals: [PROOF_NEEDED],
  };
}
