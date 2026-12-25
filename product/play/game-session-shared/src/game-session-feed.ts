import type {
  SpaceFeedEvent,
  SpaceFeedProjector,
} from '@libs/spaces-shared-ts/space-feed';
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
  gameSessionsSchema,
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

function seatChanges(
  before: GameSession | null,
  after: GameSession,
  actorId: string | null
): readonly SpaceFeedEvent[] {
  const events: SpaceFeedEvent[] = [];
  for (const side of after.sides) {
    const now = after[side];
    if (before !== null && sameParticipant(before[side], now)) continue;
    if (now.kind === 'invitation')
      events.push({
        kind: 'game-invited',
        personId: now.person,
        byId: actorId,
      });
    else if (
      before !== null &&
      now.kind === 'person' &&
      now.person !== after.creator
    )
      events.push({ kind: 'game-seated', personId: now.person });
  }
  return events;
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

export const gameSessionFeedProjector: SpaceFeedProjector = () => {
  let games: GameSessions = EMPTY_GAME_SESSIONS;
  let withdrawal: GameSessionWithdrawal | null = null;
  let rematch: GameSessionRematch | null = null;
  return ({ event, actor }) => {
    const before = games.current;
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
      games = gameSessionsSchema.parse(event.payload.games);
    else if (GameSessionProgressed.is(event))
      games = progressedGameSessions(games, event.payload);
    else return [];
    return story(before, games.current, actor?.id ?? null, withdrawal);
  };
};
