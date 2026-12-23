import { expect, test } from 'bun:test';
import {
  PlayGameSessionBot,
  StandInGameSession,
} from '@libs/game-session-shared-ts/game-session-commands';
import { GAME_SESSION_STAND_IN_MS } from '@libs/game-session-shared-ts/game-session-stand-in';
import { gameSessionSchema } from '@libs/game-session-shared-ts/game-session-state';
import {
  ChangeTournament,
  type TournamentRequest,
  TournamentsAttr,
  tournamentRevision,
} from '@libs/game-session-shared-ts/space-tournament';
import {
  ApplySpaceMembership,
  ObserveSpacePresence,
} from '@libs/spaces-shared-ts/space-service-command';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  ROOM_PRESENCE_IDENTITY,
  ROOM_SCHEDULER_IDENTITY,
} from '@pkgs/room-root-shared-ts/builtin';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import type { RoomEffect } from '@pkgs/room-root-shared-ts/types';
import { fourSeatRoom, PEOPLE } from './four-seat-room';

const AWAY_AT = 2_000;
const DUE = AWAY_AT + GAME_SESSION_STAND_IN_MS;

function bobToMove() {
  const room = fourSeatRoom();
  room.fill();
  expect(room.send('alice', { operation: 'start' }, AWAY_AT).ok).toBe(true);
  expect(
    room.send('alice', { operation: 'move', uci: 'advance', ply: 0 }, AWAY_AT)
      .ok
  ).toBe(true);
  expect(room.current().turn).toBe('black');
  return room;
}

const standIn = (room: ReturnType<typeof fourSeatRoom>, at: number) =>
  room.deliver(
    ROOM_SCHEDULER_IDENTITY,
    StandInGameSession({ gameId: room.current().id }),
    at
  );

function observePresence(
  room: ReturnType<typeof fourSeatRoom>,
  present: readonly string[],
  at: number,
  hostMemberId?: string
) {
  const result = room.deliver(
    ROOM_PRESENCE_IDENTITY,
    ObserveSpacePresence({ present, ...(hostMemberId && { hostMemberId }) }),
    at
  );
  expect(result.ok).toBe(true);
  return result.ok ? result.effects : [];
}

const players = [...PEOPLE.slice(1), 'eve'];

function arenaTable() {
  const room = fourSeatRoom();
  const join = ApplySpaceMembership({ memberId: 'eve', change: 'joined' });
  expect(room.deliver(ROOM_SERVICE_IDENTITY, join).ok).toBe(true);
  observePresence(room, ['alice', ...players], 0, 'alice');
  const change = (request: TournamentRequest, person = 'alice') => {
    expect(room.deliver(person, ChangeTournament(request)).ok).toBe(true);
  };
  change({
    operation: 'create',
    game: 'four-seat-race',
    format: 'arena',
    durationMinutes: 5,
  });
  const entry = () => present(TournamentsAttr.from(room.state())[0], 'Arena');
  const { id } = entry();
  for (const person of players) change({ operation: 'join', id }, person);
  change({ operation: 'start', id, expected: tournamentRevision(entry()) });
  change({ operation: 'pause', id, revision: 0 });
  change({ operation: 'pair', id, previous: null, players });
  for (const side of room.current().sides) {
    const { person } = room.current()[side];
    expect(room.send(person, { operation: 'accept', side }).ok).toBe(true);
  }
  for (const person of players)
    expect(room.send(person, { operation: 'ready' }).ok).toBe(true);
  expect(room.send('alice', { operation: 'start' }).ok).toBe(true);
  expect(
    room.send('bob', { operation: 'move', uci: 'advance', ply: 0 }).ok
  ).toBe(true);
  expect(room.current().black.person).toBe('carol');
  return room;
}

function expectCarolAt(room: ReturnType<typeof fourSeatRoom>, due: number) {
  expect(standIn(room, due - 1).ok).toBe(true);
  expect(room.current().standIns).toEqual([]);
  expect(standIn(room, due).ok).toBe(true);
  expect(room.current().standIns).toEqual(['black']);
}

function hasScheduledAt(
  effects: readonly RoomEffect[] | false | undefined,
  at: number
): boolean {
  if (effects === false || effects === undefined) return false;
  return effects.some((effect) => {
    const payload = 'payload' in effect ? effect.payload : undefined;
    return (
      typeof payload === 'object' &&
      payload !== null &&
      'at' in payload &&
      payload.at === at
    );
  });
}

test('the departed Arena creator cannot stall a table hosted by a present player', () => {
  const room = arenaTable();
  observePresence(room, ['alice', 'bob', 'dave', 'eve'], AWAY_AT, 'bob');
  observePresence(room, ['bob', 'dave', 'eve'], AWAY_AT + 10_000);
  const left = ApplySpaceMembership({ memberId: 'alice', change: 'left' });
  const result = room.deliver(ROOM_SERVICE_IDENTITY, left, AWAY_AT + 20_000);
  expect(hasScheduledAt(result.ok && result.effects, DUE)).toBe(true);
  expect(room.current().creator).toBe('alice');
  expectCarolAt(room, DUE);
});

test('an Arena host transfer without a presence change restarts the remaining grace period', () => {
  const room = arenaTable();
  const here = ['bob', 'dave', 'eve'];
  observePresence(room, ['alice', ...here], AWAY_AT);
  observePresence(room, here, AWAY_AT + 10_000);
  const effects = observePresence(room, here, AWAY_AT + 30_000, 'bob');
  expect(hasScheduledAt(effects, DUE + 20_000)).toBe(true);
  expectCarolAt(room, DUE + 20_000);
});

test('only the new Arena host pauses grace even across an availability outage', () => {
  const room = arenaTable();
  const here = ['alice', 'dave', 'eve'];
  observePresence(room, [...here, 'bob'], AWAY_AT, 'bob');
  observePresence(room, here, AWAY_AT + 10_000);
  room.available(false, AWAY_AT + 20_000);
  room.available(true, AWAY_AT + 30_000);
  standIn(room, DUE + 10_000);
  expect(room.current().standIns).toEqual([]);
  observePresence(room, [...here, 'bob'], DUE + 20_000);
  expectCarolAt(room, DUE + 70_000);
});

test('a casual table still waits for its creator when the space host changes', () => {
  const room = bobToMove();
  observePresence(room, ['carol', 'dave'], AWAY_AT, 'carol');
  standIn(room, DUE);
  expect(room.current().standIns).toEqual([]);
});

// regression: stand-in-move-chosen-by-creator
test("the creator cannot choose the move a stand-in makes for an away person's side", () => {
  const room = bobToMove();
  room.away({ bob: AWAY_AT });
  expect(standIn(room, DUE).ok).toBe(true);
  expect(room.current().standIns).toEqual(['black']);
  const before = room.current();
  const dictated = room.deliver(
    'alice',
    PlayGameSessionBot({
      gameId: before.id,
      ply: before.moves.length,
      side: 'black',
      at: DUE + 100,
      move: 'advance',
    }),
    DUE + 100
  );
  expect(dictated.ok).toBe(false);
  expect(room.current()).toEqual(before);
  const decided = room.deliver(
    ROOM_SCHEDULER_IDENTITY,
    PlayGameSessionBot({
      gameId: before.id,
      ply: before.moves.length,
      side: 'black',
    }),
    DUE + 200
  );
  expect(decided.ok).toBe(true);
  expect(room.current().moves).toHaveLength(before.moves.length + 1);
});

test("the creator's device still predicts its own bots' moves", () => {
  const room = fourSeatRoom();
  room.send('alice', { operation: 'create', mode: 'vs-bot' });
  room.send('alice', { operation: 'ready' });
  expect(room.send('alice', { operation: 'start' }, AWAY_AT).ok).toBe(true);
  room.send('alice', { operation: 'move', uci: 'advance', ply: 0 }, AWAY_AT);
  const played = room.deliver(
    'alice',
    PlayGameSessionBot({
      gameId: room.current().id,
      ply: 1,
      side: 'black',
      at: AWAY_AT + 100,
      move: 'advance',
    }),
    AWAY_AT + 100
  );
  expect(played.ok).toBe(true);
  expect(room.current().moves).toHaveLength(2);
});

// regression: stand-in-while-host-away
test('nobody gets a stand-in while the host is away, and the pause never counts as time away', () => {
  const room = bobToMove();
  room.away({ bob: AWAY_AT });
  room.available(false, AWAY_AT + 10_000);
  expect(standIn(room, DUE).ok).toBe(true);
  expect(room.current().standIns).toEqual([]);
  const effects = room.available(true, AWAY_AT + 40_000);
  expect(hasScheduledAt(effects, DUE + 30_000)).toBe(true);
  standIn(room, DUE + 29_000);
  expect(room.current().standIns).toEqual([]);
  standIn(room, DUE + 30_000);
  expect(room.current().standIns).toEqual(['black']);
});

// regression: stand-in-without-another-person
test('a person alone with bots, or with everyone else away, gets no stand-in', () => {
  const solo = fourSeatRoom();
  solo.send('alice', { operation: 'create', mode: 'vs-bot' });
  solo.send('alice', { operation: 'ready' });
  expect(solo.send('alice', { operation: 'start' }, AWAY_AT).ok).toBe(true);
  solo.away({ alice: AWAY_AT });
  expect(standIn(solo, DUE).ok).toBe(true);
  expect(solo.current().standIns).toEqual([]);

  const room = bobToMove();
  room.away({ alice: AWAY_AT, bob: AWAY_AT, carol: AWAY_AT });
  standIn(room, DUE);
  expect(room.current().standIns).toEqual([]);
  const deserted = bobToMove();
  deserted.away({
    alice: AWAY_AT,
    bob: AWAY_AT,
    carol: AWAY_AT,
    dave: AWAY_AT,
  });
  standIn(deserted, DUE);
  expect(deserted.current().standIns).toEqual([]);
});

test('away participants get stand-ins in side order while the host is here', () => {
  const room = bobToMove();
  room.away({ bob: AWAY_AT, carol: AWAY_AT, dave: AWAY_AT });
  expect(standIn(room, DUE).ok).toBe(true);
  expect(room.current().standIns).toEqual(['black', 'red', 'blue']);
});

test('a stand-in ends a pending takeback so the returning player can offer a draw', () => {
  const room = bobToMove();
  const moves = room.current().moves;
  const request = { operation: 'requestUndo', ply: 1 } as const;
  const approve = { operation: 'approveUndo', ply: 1 } as const;
  expect(room.send('alice', request, AWAY_AT).ok).toBe(true);
  expect(room.send('dave', approve, AWAY_AT).ok).toBe(true);
  room.away({ carol: AWAY_AT });
  expect(standIn(room, DUE - 1).ok).toBe(true);
  expect(room.current().undoApprovals).toEqual(['alice', 'dave']);
  expect(standIn(room, DUE).ok).toBe(true);
  expect(room.current().standIns).toEqual(['red']);
  expect(room.current().undoApprovals).toBeUndefined();
  room.away({});
  expect(room.send('carol', { operation: 'reclaim' }, DUE + 1).ok).toBe(true);
  expect(room.send('bob', approve, DUE + 2).ok).toBe(false);
  expect(room.send('carol', { operation: 'offer' }, DUE + 3).ok).toBe(true);
  expect(room.current().drawOfferedBy).toBe('carol');
  expect(room.current().moves).toEqual(moves);
  expect(room.current().turn).toBe('black');
});

test('the stand-in timer resumes when the host returns', () => {
  const room = bobToMove();
  observePresence(room, ['alice', 'carol', 'dave'], AWAY_AT);
  observePresence(room, ['carol', 'dave'], AWAY_AT + 10_000);
  expect(standIn(room, DUE).ok).toBe(true);
  expect(room.current().standIns).toEqual([]);

  const effects = observePresence(room, ['alice', 'carol', 'dave'], DUE);
  expect(hasScheduledAt(effects, DUE + 50_000)).toBe(true);
  expect(standIn(room, DUE + 49_999).ok).toBe(true);
  expect(room.current().standIns).toEqual([]);
  expect(standIn(room, DUE + 50_000).ok).toBe(true);
  expect(room.current().standIns).toEqual(['black']);
});

test('the stand-in timer counts overlapping host, everyone-away, and availability pauses once', () => {
  const room = bobToMove();
  observePresence(room, ['alice', 'carol', 'dave'], AWAY_AT);
  observePresence(room, ['carol', 'dave'], AWAY_AT + 10_000);
  observePresence(room, [], AWAY_AT + 15_000);
  room.available(false, AWAY_AT + 20_000);
  observePresence(room, ['carol', 'dave'], AWAY_AT + 30_000);
  observePresence(room, ['alice', 'carol', 'dave'], AWAY_AT + 40_000);
  room.available(true, AWAY_AT + 50_000);

  expect(standIn(room, DUE + 39_999).ok).toBe(true);
  expect(room.current().standIns).toEqual([]);
  expect(standIn(room, DUE + 40_000).ok).toBe(true);
  expect(room.current().standIns).toEqual(['black']);
});

test('stand-in participation survives reclaim and completion but resets on rematch', () => {
  const room = bobToMove();
  expect(room.current().hadStandIn).toBe(false);
  room.away({ bob: AWAY_AT });
  expect(standIn(room, DUE - 1).ok).toBe(true);
  expect(room.current().hadStandIn).toBe(false);
  expect(standIn(room, DUE).ok).toBe(true);
  expect(room.current().hadStandIn).toBe(true);
  room.away({});
  expect(room.send('bob', { operation: 'reclaim' }, DUE + 1).ok).toBe(true);
  expect(room.current().standIns).toEqual([]);
  expect(room.current().hadStandIn).toBe(true);
  expect(room.send('alice', { operation: 'resign' }, DUE + 2).ok).toBe(true);
  expect(room.current().status).toBe('completed');
  expect(room.current().outcome).toBe('draw');
  expect(gameSessionSchema.parse(room.current()).hadStandIn).toBe(true);
  expect(room.send('alice', { operation: 'rematch' }, DUE + 3).ok).toBe(true);
  expect(room.current().hadStandIn).toBe(false);
});

test('legacy sessions keep unknown stand-in participation', () => {
  const { hadStandIn: _flag, ...legacy } = bobToMove().current();
  expect(gameSessionSchema.parse(legacy).hadStandIn).toBeUndefined();
});
