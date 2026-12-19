import { expect, test } from 'bun:test';
import { createSpaceModule } from '@libs/spaces-shared-ts/space-module';
import { ApplySpaceMembership } from '@libs/spaces-shared-ts/space-service-command';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import { assertRoomModuleName } from '@pkgs/room-root-shared-ts/types';
import { defineGame } from '../src/game-definition';
import { gameSessionWinners } from '../src/game-session-outcome';
import { GameSessionsAttr, newGameSession } from '../src/game-session-state';
import {
  ChangeTournament,
  TournamentChanged,
  type TournamentRequest,
  tournamentRevision,
} from '../src/space-tournament';
import { fourSeatRoom, PEOPLE } from './four-seat-room';
import { rules } from './reference-game';

function registeredRoom() {
  const room = fourSeatRoom();
  function change(actor: string, request: TournamentRequest) {
    const result = room.deliver(actor, ChangeTournament(request));
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    return present(result.events.find(TournamentChanged.is), 'change').payload;
  }
  let entry = change('alice', {
    operation: 'create',
    game: 'four-seat-race',
  });
  for (const person of PEOPLE.slice(1))
    entry = change(person, { operation: 'join', id: entry.id });

  function depart(memberId: string) {
    const result = room.deliver(
      'alice',
      ApplySpaceMembership({ memberId, change: 'left' })
    );
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    return result.events.filter(TournamentChanged.is).map((e) => e.payload);
  }
  return { room, entry, change, depart };
}

test('leaving the space removes only the departing entrant before a game exists', () => {
  const { entry, depart, room } = registeredRoom();
  expect(depart('bob')).toEqual([
    { ...entry, players: ['alice', 'carol', 'dave'] },
  ]);
  expect(depart('bob')).toEqual([]);
  const stale = ChangeTournament({
    operation: 'close',
    id: entry.id,
    expected: tournamentRevision(entry),
  });
  expect(room.deliver('alice', stale).ok).toBe(false);
});

test('departure updates registration alongside game withdrawal and after the game ends', () => {
  const { room, depart } = registeredRoom();
  room.fill();
  expect(room.send('alice', { operation: 'start' }).ok).toBe(true);
  expect(depart('bob')).toMatchObject([
    { players: ['alice', 'carol', 'dave'] },
  ]);
  expect(room.current()).toMatchObject({
    status: 'completed',
    outcome: 'draw',
    outcomeReason: 'participant withdrew',
  });
  expect(depart('carol')).toMatchObject([{ players: ['alice', 'dave'] }]);
});

test('departures preserve started and archived rosters even at game index zero', () => {
  const { entry, change, depart } = registeredRoom();
  const started = change('alice', {
    operation: 'start',
    id: entry.id,
    expected: tournamentRevision(entry),
  });
  expect(started.first).toBe(0);
  expect(depart('bob')).toEqual([]);
  const archived = change('alice', {
    operation: 'close',
    id: entry.id,
    expected: tournamentRevision(started),
  });
  expect(archived).toEqual({ ...started, limit: 0 });
  expect(depart('carol')).toEqual([]);
});

test('a playing host removing a tournament opponent concedes to all other players', () => {
  const { room, entry, change } = registeredRoom();
  change('alice', {
    operation: 'start',
    id: entry.id,
    expected: tournamentRevision(entry),
  });
  room.fill();
  expect(room.send('alice', { operation: 'start' }).ok).toBe(true);
  expect(room.current().tournamentId).toBe(entry.id);
  const remove = ApplySpaceMembership({
    memberId: 'carol',
    change: 'left',
    by: 'alice',
  });
  expect(room.deliver(ROOM_SERVICE_IDENTITY, remove).ok).toBe(true);
  expect(gameSessionWinners(room.current())).toEqual(['black', 'red', 'blue']);
  expect(room.current().outcomeReason).not.toBe('participant withdrew');
});

function departure(options: {
  by?: string;
  white?: string;
  memberId?: string;
  casual?: boolean;
  canWin?: boolean;
}) {
  const definition = defineGame({
    rules: { ...rules, canWin: () => options.canWin ?? true },
    capabilities: { 'vs-human': {} },
    turnAutomation: { choose: () => 'advance-token', perform: async () => {} },
  });
  const module = createSpaceModule(
    assertRoomModuleName('departure-room'),
    [definition],
    { now: () => 0, random: () => 0, authority: true }
  );
  const state = {
    ...module.initial(),
    ...GameSessionsAttr({
      current: {
        ...newGameSession({
          id: 'pair',
          creator: 'alice',
          position: rules.initial(),
        }),
        ...(options.casual ? {} : { tournamentId: 'cup' }),
        white: { kind: 'person', person: options.white ?? 'alice' },
        black: { kind: 'person', person: 'bob' },
        status: 'active',
        startedAt: 1,
        turnStartedAt: 1,
      },
      history: [],
    }),
  };
  const payload = ApplySpaceMembership({
    change: 'left',
    memberId: options.memberId ?? 'bob',
    ...(options.by ? { by: options.by } : {}),
  });
  const result = module.decide(
    state,
    { id: 'leave', ts: 10, payload },
    ROOM_SERVICE_IDENTITY
  );
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  const next = result.events.reduce(module.reduce, state);
  return present(GameSessionsAttr.from(next).current, 'game after departure');
}

test('removing a tournament opponent counts as the host resigning, subject to normal win conditions', () => {
  expect(departure({ by: 'alice' })).toMatchObject({
    tournamentId: 'cup',
    status: 'completed',
    endedAt: 10,
    outcome: 'black wins by resignation',
    outcomeReason: '',
  });
  expect(departure({ by: 'alice', canWin: false }).outcome).toBe('draw');
});

test('a spectator host cannot award points by removal, and removing a spectator leaves play intact', () => {
  expect(departure({ by: 'alice', white: 'carol' })).toMatchObject({
    status: 'completed',
    outcome: 'draw',
    outcomeReason: 'participant withdrew',
  });
  expect(departure({ by: 'alice', memberId: 'carol' }).status).toBe('active');
});

test('voluntary departure and casual game removals keep the existing result', () => {
  for (const options of [{}, { by: 'bob' }, { by: 'alice', casual: true }])
    expect(departure(options).outcome).toBe('white wins by resignation');
});
