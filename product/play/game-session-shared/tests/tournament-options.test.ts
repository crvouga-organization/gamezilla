import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import type { Message } from '@platform/message-shared/message';
import { ROOM_ERROR_TYPE, type RoomState } from '@platform/room-shared/types';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { prepareTournamentGame } from '../src/game-session-handler';
import { gameSessionEventReducer } from '../src/game-session-router';
import { GameSessionsAttr, newGameSession } from '../src/game-session-state';
import {
  ChangeTournament,
  handleTournament,
  reduceTournament,
  type Tournament,
  TournamentChanged,
  TournamentsAttr,
  tournamentPosition,
  tournamentRevision,
  tournamentStart,
} from '../src/space-tournament';
import { rules } from './reference-game';
import { tournamentChange } from './tournament-room';

const race: GameRules = {
  ...rules,
  configuration: {
    apply(position, code) {
      if (code === 'advance')
        return rules.play(position, 'advance-token', '', [])?.position ?? null;
      if (code === 'duel' && position === 'race:1') return 'race:2';
      if (code === 'unknown-board') return 'invalid';
      if (code === 'broken') throw new Error('bad option');
      return null;
    },
    restart: (position) => position,
  },
  cooperative: (position) => position === 'race:1',
};

const table = createTurnGames([
  { rules: race, capabilities: { 'vs-human': {} } },
]);
const plain = createTurnGames([{ rules, capabilities: { 'vs-human': {} } }]);
const create = { operation: 'create', game: race.id } as const;
const room = SpaceMembersRoomAttr.seats({
  alice: { joinedAt: '2026-10-23' },
  bob: { joinedAt: '2026-10-23' },
});
const host = {
  identity: 'alice',
  commandId: 'cup',
  ts: 42,
  random: () => 0,
  authority: true,
};

function registered(options?: string[]) {
  const result = handleTournament(room, host, { ...create, options }, table);
  const event = tournamentChange(result);
  return present(
    TournamentsAttr.from(reduceTournament(room, event.payload))[0],
    'saved event'
  );
}

test('create and saved tournaments enforce the same bounded list of choice codes', () => {
  const entry = registered();
  for (const options of [[], ['a'.repeat(128)], Array(32).fill('advance')]) {
    expect(ChangeTournament.validatePayload({ ...create, options })).toBe(true);
    expect(TournamentChanged.validatePayload({ ...entry, options })).toBe(true);
  }
  for (const options of [
    null,
    'duel',
    [1],
    [''],
    ['a'.repeat(129)],
    Array(33).fill('advance'),
  ]) {
    expect(ChangeTournament.validatePayload({ ...create, options })).toBe(
      false
    );
    expect(TournamentChanged.validatePayload({ ...entry, options })).toBe(
      false
    );
  }
});

test('fixed setup preserves the order of options and evaluates competition after the last choice', () => {
  const options = ['advance', 'duel'];
  expect(tournamentPosition(race, race.initial(), options)).toBe('race:2');
  expect(tournamentPosition(race, 'race:2', ['advance'])).toBe('race:3');
  expect(tournamentPosition(race, race.initial(), [])).toBe(race.initial());
  expect(registered(options).options).toEqual(options);
  expect(registered([]).options).toEqual([]);
  expect(registered()).not.toHaveProperty('options');
});

test('unavailable, invalid or cooperative setups cannot become fixed events', () => {
  for (const options of [
    ['advance'],
    ['duel', 'advance'],
    ['advance', 'unknown'],
    ['unknown-board'],
    ['broken'],
  ]) {
    expect(tournamentPosition(race, race.initial(), options)).toBeNull();
    expect(handleTournament(room, host, { ...create, options }, table).ok).toBe(
      false
    );
  }
  expect(
    handleTournament(room, host, { ...create, options: [] }, plain).ok
  ).toBe(false);
  expect(handleTournament(room, host, create, plain).ok).toBe(true);
});

const guest = { ...host, identity: 'bob' };
const arena = {
  id: host.commandId,
  game: race.id,
  seats: 2,
  players: [host.identity],
  createdAt: host.ts,
  first: null,
  limit: null,
  format: 'arena',
  durationMinutes: 5,
  startsAt: 60_042,
} satisfies Tournament;
const join = { operation: 'join', id: arena.id } as const;
const unavailable = {
  ok: false,
  error: {
    type: ROOM_ERROR_TYPE.conflict,
    reason: 'tournament options unavailable',
  },
} as const;

test('a saved Arena with unavailable rules refuses a due start without starting the clock', () => {
  const solo = createTurnGames([{ rules: race, capabilities: {} }]);
  for (const [options, games] of [
    [['retired'], table],
    [['advance'], table],
    [['unknown-board'], table],
    [['broken'], table],
    [[], plain],
    [['advance', 'duel'], solo],
  ] as const) {
    const entry = {
      ...arena,
      options: [...options],
      players: ['alice', 'bob'],
    };
    const state = { ...room, ...TournamentsAttr([entry]) };
    const result = handleTournament(
      state,
      { ...host, ts: arena.startsAt },
      { operation: 'start', id: entry.id, expected: tournamentRevision(entry) },
      games
    );
    expect(result).toEqual(unavailable);
    expect(TournamentsAttr.from(state)).toEqual([entry]);
    expect(TournamentsAttr.from(state)[0]).not.toHaveProperty('endsAt');
  }
});

test('unavailable fixed rules block joining but still allow leaving and cancelling', () => {
  const entry = { ...arena, options: ['retired'] };
  const state = { ...room, ...TournamentsAttr([entry]) };
  expect(handleTournament(state, guest, join, table)).toEqual(unavailable);
  const leave = { operation: 'leave', id: entry.id } as const;
  const left = tournamentChange(handleTournament(state, host, leave, table));
  expect(left.payload.players).toEqual([]);
  const close = {
    operation: 'close',
    id: entry.id,
    expected: tournamentRevision(left.payload),
  } as const;
  const empty = reduceTournament(state, left.payload);
  const stale = {
    operation: 'start',
    id: entry.id,
    expected: tournamentRevision(entry),
  } as const;
  expect(handleTournament(empty, host, stale, table)).toMatchObject({
    ok: false,
    error: { reason: 'tournament changed' },
  });
  const closed = tournamentChange(handleTournament(empty, host, close, table));
  expect(TournamentsAttr.from(reduceTournament(empty, closed.payload))).toEqual(
    []
  );
});

test('valid fixed rules and legacy unrestricted Arenas join and start at the actual kickoff', () => {
  for (const entry of [
    arena,
    { ...arena, options: [] },
    { ...arena, options: ['advance', 'duel'] },
  ]) {
    const games = 'options' in entry ? table : plain;
    const state = { ...room, ...TournamentsAttr([entry]) };
    const joined = tournamentChange(
      handleTournament(state, guest, join, games)
    ).payload;
    const started = handleTournament(
      reduceTournament(state, joined),
      { ...host, ts: 70_000 },
      {
        operation: 'start',
        id: entry.id,
        expected: tournamentRevision(joined),
      },
      games
    );
    expect(tournamentChange(started).payload).toEqual({
      ...entry,
      players: ['alice', 'bob'],
      first: 0,
      endsAt: 370_000,
    });
  }
});

test('only tables paired for this fixed tournament can score, even for the default setup', () => {
  const game = newGameSession({
    id: 'table',
    creator: 'alice',
    position: race.initial(),
  });
  game.black = { kind: 'person', person: 'bob' };
  game.status = 'active';
  for (const options of [[], ['advance', 'duel'], undefined]) {
    const entry = {
      ...registered(options),
      players: ['alice', 'bob'],
      first: 0,
    };
    const state = TournamentsAttr([entry]);
    game.fen =
      tournamentPosition(race, race.initial(), options ?? []) ?? race.initial();
    const unrestricted = options === undefined ? entry.id : undefined;
    expect(tournamentStart(state, game, table).tournamentId).toBe(unrestricted);
    expect(
      tournamentStart(state, { ...game, tournamentRules: 'old' }, table)
        .tournamentId
    ).toBe(unrestricted);
    expect(
      tournamentStart(state, { ...game, tournamentRules: entry.id }, table)
        .tournamentId
    ).toBe(entry.id);
  }
});

function currentAfter(state: RoomState, events: readonly Message[]) {
  let next = state;
  for (const event of events)
    next = gameSessionEventReducer.dispatch(next, undefined, event, (s) => s);
  return present(GameSessionsAttr.from(next).current, 'the paired game');
}

test('each paired game deals its options from its own identity', () => {
  const seeds: (string | undefined)[] = [];
  const dealt = createTurnGames([
    {
      rules: {
        ...race,
        configuration: {
          apply: (_position, _code, seed) => {
            seeds.push(seed);
            return 'race:2';
          },
          restart: (position) => position,
        },
      },
      capabilities: { 'vs-human': {} },
    },
  ]);
  const players = ['alice', 'bob'];
  const entry = {
    ...registered(['advance', 'duel']),
    players,
    first: 0,
  };
  const state = { ...room, ...TournamentsAttr([entry]) };
  const pair = { operation: 'pair', id: entry.id, previous: null } as const;
  const paired = ['first', 'second'].map((commandId) => {
    const result = prepareTournamentGame(
      state,
      { ...host, commandId },
      { ...pair, players },
      dealt
    );
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    return currentAfter(state, result.events);
  });
  expect(paired.map((game) => game.fen)).toEqual(['race:2', 'race:2']);
  const [first, second] = paired.map((game) => game.id);
  expect(first).not.toBe(second);
  expect(seeds).toEqual([first, first, second, second]);
});
