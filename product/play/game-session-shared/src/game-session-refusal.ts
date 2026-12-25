import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import { canCancelExpiredArena } from './arena-fixture';
import type {
  GameSessionChoice,
  GameSessionOperation,
} from './game-session-choice';
import {
  gameSessionCreatorCan,
  gameSessionCreatorScoped,
} from './game-session-creator-permission';
import { gameSessionPermission } from './game-session-permissions';
import { gameSessionRematchRefusal } from './game-session-rematch';
import type {
  GameSession,
  GameSessionParticipant,
  GameSessionSide,
} from './game-session-state';
import {
  gameSessionAwaitingSetup,
  gameSessionPersonSide,
  gameSessionPlayingSide,
  gameSessionSharesBoard,
  gameSessionStartable,
  gameSessionTerminal,
  otherGameSessionSide,
} from './game-session-state';

export const GAME_SESSION_AWAY_CLAIM_MS = 60_000;

export type GameSessionRoom = {
  readonly state?: RoomState;
  readonly members: readonly string[];
  readonly restricted: (a: string, b: string) => boolean;
  readonly awaySince: (person: string) => number | null;
  readonly now: number;
};

const GAME_SESSION_SETTING_OPERATIONS: readonly GameSessionOperation[] = [
  'local',
  'rules',
  'take',
  'difficulty',
  'open',
  'close',
  'invite',
  'accept',
  'decline',
  'revoke',
  'claim',
  'release',
  'ready',
  'unready',
  'swap',
  'clock',
  'untimed',
];
const ACTIVE_PARTICIPANT_OPERATIONS: readonly GameSessionOperation[] = [
  'setup',
  'takeback',
  'requestUndo',
  'approveUndo',
  'declineUndo',
  'withdrawUndo',
  'resign',
  'offer',
  'claimWin',
  'commit',
  'reclaim',
];
const PARTICIPANT_OPERATIONS: readonly GameSessionOperation[] = [
  ...ACTIVE_PARTICIPANT_OPERATIONS,
  'ready',
  'unready',
];
const ACTIVE_GAME_OPERATIONS: readonly GameSessionOperation[] = [
  ...ACTIVE_PARTICIPANT_OPERATIONS,
  'agree',
  'reject',
  'move',
];

function choiceParticipant(
  game: GameSession,
  choice: GameSessionChoice
): GameSessionParticipant | null {
  return 'side' in choice ? game[choice.side] : null;
}

const REMATCH_OPERATIONS: readonly GameSessionOperation[] = [
  'rematch',
  'declineRematch',
];

function creationRefusal(
  game: GameSession | null,
  operation: GameSessionOperation
): string {
  if (game === null)
    return REMATCH_OPERATIONS.includes(operation) ? 'no finished game' : '';
  return gameSessionTerminal(game) ? '' : 'finish or cancel first';
}

function statusRefusal(game: GameSession, choice: GameSessionChoice): string {
  if (game.status === 'completed') return 'finished';
  if (game.status === 'cancelled') return 'cancelled';
  return game.status !== 'configuring' &&
    GAME_SESSION_SETTING_OPERATIONS.includes(choice.operation)
    ? 'already started'
    : '';
}

function lifecycleRefusal(
  game: GameSession | null,
  choice: GameSessionChoice
): string {
  if (
    choice.operation === 'create' ||
    REMATCH_OPERATIONS.includes(choice.operation)
  )
    return creationRefusal(game, choice.operation);
  if (game === null) return 'no Game Session';
  return statusRefusal(game, choice);
}

function reservedFor(game: GameSession, person: string): boolean {
  return game.sides.some((side) => game[side].person === person);
}

function claimRefusal(
  game: GameSession,
  choice: GameSessionChoice,
  actor: string,
  room: GameSessionRoom
): string {
  if (choice.operation !== 'claim') return '';
  if (room.restricted(game.creator, actor)) return 'side not available';
  const participant = game[choice.side];
  if (participant.kind !== 'open')
    return participant.kind === 'person' && participant.person === actor
      ? ''
      : 'not an open place';
  return reservedFor(game, actor) ? 'one side per person' : '';
}

function invitationRefusal(
  game: GameSession,
  choice: GameSessionChoice,
  room: GameSessionRoom
): string {
  if (choice.operation !== 'invite') return '';
  const participant = choiceParticipant(game, choice);
  if (!room.members.includes(choice.person)) return 'person not in the space';
  if (room.restricted(game.creator, choice.person)) return 'cannot be invited';
  return reservedFor(game, choice.person) &&
    participant?.person !== choice.person
    ? 'one side per person'
    : '';
}

function takeRefusal(
  game: GameSession,
  choice: GameSessionChoice,
  actor: string
): string {
  if (choice.operation !== 'take' || !reservedFor(game, actor)) return '';
  return choiceParticipant(game, choice)?.person === actor
    ? ''
    : 'one side per person';
}

function invitationResponseRefusal(
  game: GameSession,
  choice: GameSessionChoice,
  actor: string
): string {
  const participant = choiceParticipant(game, choice);
  if (
    (choice.operation === 'accept' || choice.operation === 'decline') &&
    (participant?.kind !== 'invitation' || participant.person !== actor)
  )
    return 'not your invitation';
  if (choice.operation === 'revoke' && participant?.kind !== 'invitation')
    return 'no invitation';
  return '';
}

function releaseRefusal(
  game: GameSession,
  choice: GameSessionChoice,
  actor: string
): string {
  if (choice.operation !== 'release') return '';
  const participant = choiceParticipant(game, choice);
  return participant?.kind !== 'person' || participant.person !== actor
    ? 'not your side'
    : '';
}

function participationRefusal(
  game: GameSession,
  choice: GameSessionChoice,
  actor: string
): string {
  return PARTICIPANT_OPERATIONS.includes(choice.operation) &&
    gameSessionPersonSide(game, actor) === null
    ? 'not a participant'
    : '';
}

function relationshipRefusal(
  game: GameSession,
  choice: GameSessionChoice,
  actor: string,
  room: GameSessionRoom
): string {
  return (
    takeRefusal(game, choice, actor) ||
    invitationRefusal(game, choice, room) ||
    invitationResponseRefusal(game, choice, actor) ||
    claimRefusal(game, choice, actor, room) ||
    releaseRefusal(game, choice, actor) ||
    participationRefusal(game, choice, actor)
  );
}

function restrictedPlayers(game: GameSession, room: GameSessionRoom): boolean {
  const people = new Set([game.creator]);
  for (const side of game.sides) {
    const seat = game[side];
    if (seat.kind !== 'person' || people.has(seat.person)) continue;
    for (const other of people) {
      if (room.restricted(other, seat.person)) return true;
    }
    people.add(seat.person);
  }
  return false;
}

function startRefusal(
  game: GameSession,
  choice: GameSessionChoice,
  room: GameSessionRoom
): string {
  if (choice.operation !== 'start' || game.status !== 'configuring') return '';
  if (
    !game.sides.every(
      (side) =>
        game[side].kind === 'person' ||
        game[side].kind === 'bot' ||
        game[side].kind === 'local'
    )
  )
    return game.sides.length === 2
      ? 'both sides need participants'
      : 'every side needs a participant';
  if (!gameSessionStartable(game)) return 'every person must be ready';
  return restrictedPlayers(game, room) ? 'choices changed' : '';
}

function playingDuel(game: GameSession, actor: string) {
  return (
    game.status === 'active' &&
    game.sides.length === 2 &&
    game.sides.every((side) => game[side].kind === 'person') &&
    gameSessionPersonSide(game, actor) !== null
  );
}

export function gameSessionCancelRefusal(
  game: GameSession,
  actor: string,
  room?: GameSessionRoom
): string {
  if (game.status === 'active' && game.tournamentId && !game.hadStandIn)
    return 'resign instead';
  if (canCancelExpiredArena(game, actor, room)) return '';
  if (gameSessionCreatorCan(game, actor, PERMISSION.gameSessionCancel))
    return '';
  if (!playingDuel(game, actor)) return 'only the creator';
  return game.moves.length >= game.sides.length ? 'resign instead' : '';
}

export function gameSessionAwayClaimAt(
  game: GameSession,
  side: GameSessionSide,
  awaySince: GameSessionRoom['awaySince']
): number | null {
  if (game.status !== 'active' || game.sides.length !== 2) return null;
  const opponent = game[otherGameSessionSide(side)];
  if (opponent.kind !== 'person') return null;
  const since = awaySince(opponent.person);
  if (since === null) return null;
  return Math.max(game.startedAt ?? since, since) + GAME_SESSION_AWAY_CLAIM_MS;
}

function claimWinRefusal(
  game: GameSession,
  actor: string,
  room: GameSessionRoom
): string {
  const side = gameSessionPersonSide(game, actor);
  if (side === null) return 'not a participant';
  const at = gameSessionAwayClaimAt(game, side, room.awaySince);
  return at !== null && room.now >= at ? '' : 'may still return';
}

function drawOfferRefusal(
  game: GameSession,
  choice: GameSessionChoice
): string {
  if (choice.operation !== 'offer') return '';
  if (gameSessionAwaitingSetup(game)) return 'every side chooses a setup first';
  if (game.sides.every((side) => game[side].kind === 'person')) return '';
  return game.sides.length === 2
    ? 'draw agreement needs two people'
    : 'draw agreement needs every participant to be a person';
}

function inactiveRefusal(game: GameSession, choice: GameSessionChoice): string {
  return ACTIVE_GAME_OPERATIONS.includes(choice.operation) &&
    game.status !== 'active'
    ? 'not started'
    : '';
}

function declinedOfferRefusal(
  game: GameSession,
  choice: GameSessionChoice,
  actor: string
): string {
  if (choice.operation === 'offer' && game.undoApprovals?.length)
    return 'takeback pending';
  return choice.operation === 'offer' && game.declinedOffers.includes(actor)
    ? 'offer again after moving'
    : '';
}

function cancelOrWinClaimRefusal(
  game: GameSession,
  choice: GameSessionChoice,
  actor: string,
  room: GameSessionRoom
): string {
  if (choice.operation === 'cancel')
    return gameSessionCancelRefusal(game, actor, room);
  if (choice.operation === 'claimWin')
    return claimWinRefusal(game, actor, room);
  return '';
}

function drawAnswerRefusal(
  game: GameSession,
  choice: GameSessionChoice,
  actor: string
): string {
  if (choice.operation !== 'agree' && choice.operation !== 'reject') return '';
  return gameSessionPersonSide(game, actor) === null ||
    game.drawOfferedBy === '' ||
    game.drawOfferedBy === actor
    ? 'not the other participant'
    : '';
}

function playRefusal(
  game: GameSession,
  choice: GameSessionChoice,
  actor: string,
  room: GameSessionRoom
): string {
  return (
    inactiveRefusal(game, choice) ||
    drawOfferRefusal(game, choice) ||
    declinedOfferRefusal(game, choice, actor) ||
    cancelOrWinClaimRefusal(game, choice, actor, room) ||
    drawAnswerRefusal(game, choice, actor) ||
    startRefusal(game, choice, room) ||
    turnRefusal(game, choice, actor)
  );
}

function reclaimRefusal(
  game: GameSession,
  side: GameSessionSide | null
): string {
  return side !== null && game.standIns.includes(side)
    ? ''
    : 'no stand-in plays your side';
}

function turnRefusal(
  game: GameSession,
  choice: GameSessionChoice,
  actor: string
): string {
  const side = gameSessionPersonSide(game, actor);
  if (choice.operation === 'reclaim') return reclaimRefusal(game, side);
  if (choice.operation !== 'move' && choice.operation !== 'commit') return '';
  if (side !== null && game.standIns.includes(side))
    return 'a stand-in plays your side';
  const refusal =
    choice.operation === 'commit'
      ? commitRefusal(game, side)
      : moveTurnRefusal(game, actor);
  if (refusal !== '') return refusal;
  return choice.ply === game.moves.length ? '' : 'board changed';
}

function commitRefusal(
  game: GameSession,
  side: GameSessionSide | null
): string {
  if (side === null) return 'not a participant';
  if (game.committed.includes(side)) return 'already chosen';
  return game.awaiting.includes(side) ? '' : 'nothing to choose now';
}

function moveTurnRefusal(game: GameSession, actor: string): string {
  if (gameSessionAwaitingSetup(game)) return 'every side chooses a setup first';
  if (game.awaiting.length > 0) return 'every side chooses first';
  return gameSessionPlayingSide(game, actor) === game.turn
    ? ''
    : 'only the participant to move may play';
}

export function gameSessionCreatorRefusal(
  game: GameSession | null,
  choice: GameSessionChoice,
  actor: string,
  room?: GameSessionRoom
): string {
  const key = gameSessionPermission(choice.operation);
  if (
    game === null ||
    (key === PERMISSION.gameSessionCancel &&
      (gameSessionPersonSide(game, actor) !== null ||
        canCancelExpiredArena(game, actor, room))) ||
    !gameSessionCreatorScoped(key) ||
    gameSessionCreatorCan(game, actor, key)
  )
    return '';
  return 'only the creator';
}

function gameIdentityRefusal(
  game: GameSession | null,
  choice: GameSessionChoice
): string {
  return choice.gameId !== (game?.id ?? null) ? 'choices changed' : '';
}

function revisionRefusal(game: GameSession, choice: GameSessionChoice): string {
  return (GAME_SESSION_SETTING_OPERATIONS.includes(choice.operation) ||
    choice.operation === 'start' ||
    choice.operation === 'takeback' ||
    game.rewound ||
    (choice.operation === 'move' && gameSessionSharesBoard(game)) ||
    choice.operation === 'cancel') &&
    choice.revision !== game.revision
    ? 'choices changed'
    : '';
}

function sideRefusal(game: GameSession, choice: GameSessionChoice): string {
  return 'side' in choice && !game.sides.includes(choice.side)
    ? 'side not available'
    : '';
}

function clockRefusal(game: GameSession, choice: GameSessionChoice): string {
  if (
    game.tournamentClock &&
    (choice.operation === 'clock' || choice.operation === 'untimed')
  )
    return 'tournament time control is fixed';
  return validateClock(choice);
}

function validateClock(choice: GameSessionChoice) {
  if (choice.operation !== 'clock') return '';
  return !Number.isInteger(choice.minutes) ||
    choice.minutes < 1 ||
    choice.minutes > 180 ||
    !Number.isInteger(choice.increment) ||
    choice.increment < 0 ||
    choice.increment > 60
    ? 'invalid time choice'
    : '';
}

function existingGameRefusal(
  game: GameSession,
  choice: GameSessionChoice,
  actor: string,
  room: GameSessionRoom
): string {
  if (room.state !== undefined && REMATCH_OPERATIONS.includes(choice.operation))
    return gameSessionRematchRefusal(room.state, game, choice, actor);
  return (
    revisionRefusal(game, choice) ||
    sideRefusal(game, choice) ||
    relationshipRefusal(game, choice, actor, room) ||
    clockRefusal(game, choice) ||
    playRefusal(game, choice, actor, room)
  );
}

export function gameSessionRefusal(
  game: GameSession | null,
  choice: GameSessionChoice,
  actor: string,
  room: GameSessionRoom
): string {
  if (!room.members.includes(actor)) return 'not in the space';
  const beforeGame =
    gameSessionCreatorRefusal(game, choice, actor, room) ||
    lifecycleRefusal(game, choice) ||
    gameIdentityRefusal(game, choice);
  if (beforeGame !== '') return beforeGame;
  if (game === null) return '';
  return existingGameRefusal(game, choice, actor, room);
}
