import type {
  SpaceFeedEvent,
  SpaceFeedProjector,
} from '@product/spaces-shared/space-feed';
import {
  SpaceSeatJoined,
  SpaceSeatLeft,
} from '@product/spaces-shared/space-members-messages';
import {
  GameSessionProgressed,
  GameSessionsChanged,
} from './game-session-commands';
import {
  gameSessionOutcomeReason,
  gameSessionWinners,
} from './game-session-outcome';
import { progressedGameSessions } from './game-session-progress';
import {
  type GameSessionRematch,
  GameSessionRematchChanged,
} from './game-session-rematch';
import type {
  GameSession,
  GameSessionParticipant,
  GameSessionSide,
  GameSessions,
} from './game-session-state';
import {
  EMPTY_GAME_SESSIONS,
  GameSessionsAttr,
  gameSessionTerminal,
} from './game-session-state';
import {
  type GameSessionWithdrawal,
  GameSessionWithdrew,
  gameSessionEarlyEndOf,
} from './game-session-withdrawal';

function personOf(participant: GameSessionParticipant): string | null {
  return participant.kind === 'person' ? participant.person : null;
}

function sameParticipant(
  a: GameSessionParticipant,
  b: GameSessionParticipant
): boolean {
  return a.kind === b.kind && a.person === b.person;
}

function seatChange(
  before: GameSessionParticipant | null,
  now: GameSessionParticipant,
  { creator, actorId }: { creator: string; actorId: string | null }
): SpaceFeedEvent | null {
  if (now.kind === 'invitation')
    return { kind: 'game-invited', personId: now.person, byId: actorId };
  if (before === null) return null;
  if (now.kind === 'person' && now.person !== creator)
    return { kind: 'game-seated', personId: now.person };
  const invited = before.kind === 'invitation' ? before.person : null;
  return now.kind === 'open' && invited !== null && invited === actorId
    ? { kind: 'game-invitation-declined', personId: invited }
    : null;
}

function seatChanges(
  before: GameSession | null,
  after: GameSession,
  actorId: string | null
): readonly SpaceFeedEvent[] {
  return after.sides.flatMap((side) => {
    const previous = before?.[side] ?? null;
    if (previous !== null && sameParticipant(previous, after[side])) return [];
    return (
      seatChange(previous, after[side], { creator: after.creator, actorId }) ??
      []
    );
  });
}

function readyChanges(
  before: GameSession,
  after: GameSession
): readonly SpaceFeedEvent[] {
  const events: SpaceFeedEvent[] = [];
  const toggled = (side: GameSessionSide, ready: boolean): void => {
    const personId = personOf(after[side]);
    if (personId !== null) events.push({ kind: 'game-ready', personId, ready });
  };
  for (const side of after.ready)
    if (!before.ready.includes(side)) toggled(side, true);
  for (const side of before.ready)
    if (!after.ready.includes(side)) toggled(side, false);
  return events;
}

function endedBy(
  after: GameSession,
  withdrawal: GameSessionWithdrawal | null
): Pick<Extract<SpaceFeedEvent, { kind: 'game-ended' }>, 'endedBy'> {
  const early = gameSessionEarlyEndOf(after, withdrawal);
  if (early === null || early.side === null || early.how === 'withdrew')
    return {};
  const personId = personOf(after[early.side]);
  return personId === null ? {} : { endedBy: { personId, how: early.how } };
}

function endedEvent(
  after: GameSession,
  withdrawal: GameSessionWithdrawal | null
): SpaceFeedEvent {
  if (after.status === 'cancelled') return { kind: 'game-cancelled' };
  const winners = gameSessionWinners(after);
  const draw = after.outcome === 'draw' || winners.length === 0;
  return {
    kind: 'game-ended',
    draw,
    winnerIds: draw
      ? []
      : winners.flatMap((side) => {
          const personId = personOf(after[side]);
          return personId === null ? [] : [personId];
        }),
    reason: gameSessionOutcomeReason(after.outcome) || after.outcomeReason,
    ...endedBy(after, withdrawal),
  };
}

function moveChange(
  before: GameSession,
  after: GameSession
): SpaceFeedEvent | null {
  const removed = before.moves.length - after.moves.length;
  if (removed > 0 && before.status === 'active' && after.status === 'active')
    return { kind: 'game-takeback', moves: removed };
  const added = after.moves.slice(before.moves.length);
  const last = added.at(-1);
  if (last === undefined) return null;
  const player = before[before.turn];
  return {
    kind: 'game-move',
    personId: personOf(player),
    ...(player.kind === 'local' ? { local: true } : {}),
    move: last.san,
    moves: added.length,
  };
}

function setupChanges(
  before: GameSession,
  after: GameSession,
  actorId: string | null
): readonly SpaceFeedEvent[] {
  if (before.status !== 'configuring' || after.status !== 'configuring')
    return [];
  return [
    ...seatChanges(before, after, actorId),
    ...readyChanges(before, after),
  ];
}

function playChanges(
  before: GameSession,
  after: GameSession,
  withdrawal: GameSessionWithdrawal | null
): readonly SpaceFeedEvent[] {
  const events: SpaceFeedEvent[] = [];
  if (before.status === 'configuring' && after.status === 'active')
    events.push({ kind: 'game-started' });
  const move = moveChange(before, after);
  if (move !== null) events.push(move);
  if (
    after.drawOfferedBy !== '' &&
    after.drawOfferedBy !== before.drawOfferedBy
  )
    events.push({ kind: 'game-draw-offered', personId: after.drawOfferedBy });
  if (before.status !== after.status && gameSessionTerminal(after))
    events.push(endedEvent(after, withdrawal));
  return events;
}

function begun(
  after: GameSession,
  actorId: string | null,
  withdrawal: GameSessionWithdrawal | null
): readonly SpaceFeedEvent[] {
  const events: SpaceFeedEvent[] = [
    {
      kind: 'game-created',
      personId: after.creator,
      bot: after.mode === 'vs-bot',
    },
    ...seatChanges(null, after, actorId),
  ];
  if (after.status === 'active') events.push({ kind: 'game-started' });
  else if (gameSessionTerminal(after))
    events.push(endedEvent(after, withdrawal));
  return events;
}

function story(
  before: GameSession | null,
  after: GameSession | null,
  actorId: string | null,
  withdrawal: GameSessionWithdrawal | null
): readonly SpaceFeedEvent[] {
  if (after === null) return [];
  if (before === null || before.id !== after.id)
    return begun(after, actorId, withdrawal);
  return [
    ...setupChanges(before, after, actorId),
    ...playChanges(before, after, withdrawal),
  ];
}

function rematchChange(
  before: GameSessionRematch | null,
  after: GameSessionRematch
): readonly SpaceFeedEvent[] {
  const same = before?.gameId === after.gameId ? before : null;
  const asker = after.agreed[0];
  if (asker !== undefined && (same?.agreed.length ?? 0) === 0)
    return [{ kind: 'game-rematch-offered', personId: asker }];
  if (after.declinedBy !== '' && same?.declinedBy !== after.declinedBy)
    return [{ kind: 'game-rematch-declined', personId: after.declinedBy }];
  return [];
}

export function declinedGameInvitations(
  events: readonly SpaceFeedEvent[]
): readonly string[] {
  let declined: readonly string[] = [];
  for (const event of events) {
    if (event.kind === 'game-created') declined = [];
    else if (event.kind === 'game-invitation-declined')
      declined = [
        ...declined.filter((id) => id !== event.personId),
        event.personId,
      ];
    else if (event.kind === 'game-invited' || event.kind === 'game-seated')
      declined = declined.filter((id) => id !== event.personId);
  }
  return declined;
}

export const gameSessionFeedProjector: SpaceFeedProjector = () => {
  let games: GameSessions = EMPTY_GAME_SESSIONS;
  let withdrawal: GameSessionWithdrawal | null = null;
  let rematch: GameSessionRematch | null = null;
  let departed: string | null = null;
  return ({ event, actor }) => {
    const before = games.current;
    if (SpaceSeatLeft.is(event)) {
      departed = event.payload.memberId;
      return [];
    }
    if (SpaceSeatJoined.is(event)) {
      departed = null;
      return [];
    }
    if (GameSessionWithdrew.is(event)) {
      withdrawal = event.payload;
      return [];
    }
    if (GameSessionRematchChanged.is(event)) {
      const told = rematchChange(rematch, event.payload);
      rematch = event.payload;
      return told;
    }
    if (GameSessionsChanged.is(event))
      games = GameSessionsAttr.parse(event.payload.games);
    else if (GameSessionProgressed.is(event))
      games = progressedGameSessions(games, event.payload);
    else return [];
    const told = story(before, games.current, actor?.id ?? null, withdrawal);
    const leaver = departed;
    departed = null;
    return told.filter(
      (each) =>
        each.kind !== 'game-invitation-declined' || each.personId !== leaver
    );
  };
};
