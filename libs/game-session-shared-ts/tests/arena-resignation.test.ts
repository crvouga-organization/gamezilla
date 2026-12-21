import { expect, test } from 'bun:test';
import {
  SpaceMembersRoomAttr,
  spaceSeatMemberIds,
} from '@libs/spaces-shared-ts/space-members-messages';
import { createSpaceModule } from '@libs/spaces-shared-ts/space-module';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Message } from '@pkgs/message-shared-ts/message';
import { assertRoomModuleName } from '@pkgs/room-root-shared-ts/types';
import { GAME_SIDES } from '@pkgs/turn-game-shared-ts/game-rules';
import { isArenaResignation } from '../src/arena-fixture';
import { tournamentResults } from '../src/competition-results';
import { defineGame } from '../src/game-definition';
import type { GameSessionInput } from '../src/game-session-choice';
import { ChangeGameSession } from '../src/game-session-commands';
import { GameSessionsAttr } from '../src/game-session-state';
import {
  ChangeTournament,
  TournamentsAttr,
  tournamentRevision,
} from '../src/space-tournament';
import { rules } from './reference-game';

function room(seats: number) {
  const definition = defineGame({
    rules: { ...rules, sides: GAME_SIDES.slice(0, seats) },
    capabilities: { 'vs-human': {} },
    turnAutomation: {
      choose: () => 'advance-token',
      perform: () => Promise.resolve(),
    },
  });
  const module = createSpaceModule(
    assertRoomModuleName('arena-resign'),
    [definition],
    { now: () => 0, random: () => 0, authority: true }
  );
  const roster = ['alice', 'bob', 'carol', 'dave', 'eve'].slice(0, seats + 1);
  let state = {
    ...module.initial(),
    ...SpaceMembersRoomAttr.seats(
      Object.fromEntries(roster.map((p) => [p, { joinedAt: '2026-01-01' }]))
    ),
  };
  let sequence = 0;
  function deliver(actor: string, payload: Message, ts = 0) {
    const id = `cmd-${++sequence}`;
    const result = module.decide(state, { id, ts, payload }, actor);
    if (result.ok) state = result.events.reduce(module.reduce, state);
    return result.ok;
  }
  const sessions = () => GameSessionsAttr.from(state);
  const current = () => present(sessions().current, 'current game');
  const entry = () => present(TournamentsAttr.from(state)[0], 'tournament');
  const scores = () => tournamentResults(entry(), sessions(), () => rules.id);
  const members = () => spaceSeatMemberIds(state);
  const warning = () => isArenaResignation(state, current());
  function play(actor: string, input: GameSessionInput, ts = 0) {
    const { id, revision } = current();
    return deliver(
      actor,
      ChangeGameSession({ ...input, gameId: id, revision }),
      ts
    );
  }
  return {
    roster,
    deliver,
    play,
    current,
    sessions,
    entry,
    scores,
    members,
    warning,
  };
}

function tournament(seats: number, arena = true) {
  const table = room(seats);
  const { roster, deliver, entry, sessions, scores, play, current } = table;
  const settings = arena
    ? { format: 'arena' as const, durationMinutes: 5 }
    : {};
  const create = ChangeTournament({
    operation: 'create',
    game: rules.id,
    ...settings,
  });
  expect(deliver('alice', create)).toBe(true);
  const { id } = entry();
  for (const actor of roster.slice(1))
    expect(deliver(actor, ChangeTournament({ operation: 'join', id }))).toBe(
      true
    );
  const expected = tournamentRevision(entry());
  expect(
    deliver('alice', ChangeTournament({ operation: 'start', id, expected }))
  ).toBe(true);
  function pair(players: string[]) {
    const previous = sessions().current?.id ?? null;
    return deliver(
      'alice',
      ChangeTournament({ operation: 'pair', id, players, previous })
    );
  }
  function start() {
    const players = present(
      scores().fixtures.find((f) => !f.game),
      'next fixture'
    ).people;
    expect(pair(players)).toBe(true);
    expect(table.warning()).toBe(false);
    for (const side of current().sides) {
      const seat = current()[side];
      if (seat.kind === 'invitation')
        expect(play(seat.person, { operation: 'accept', side })).toBe(true);
    }
    for (const actor of players)
      expect(play(actor, { operation: 'ready' })).toBe(true);
    expect(play('alice', { operation: 'start' })).toBe(true);
    return players;
  }
  return { ...table, start, pair };
}

test.each([3, 4])(
  'resigning from a %i-seat Arena table preserves earlier points and excludes only the resigning player from future games',
  (seats) => {
    const { start, pair, entry, play, current, scores, members, warning } =
      tournament(seats);
    const first = start();
    for (const [index, actor] of first.entries())
      expect(play(actor, { operation: index ? 'agree' : 'offer' })).toBe(true);
    expect(entry().withdrawals).toBeUndefined();
    const previous = current().id;
    const table = start();
    expect(warning()).toBe(true);
    const actor = present(
      table.find((p) => first.includes(p) && p !== 'alice'),
      'returning player'
    );
    const spectator = present(
      first.find((p) => !table.includes(p)),
      'waiting player'
    );
    expect(play(spectator, { operation: 'resign' })).toBe(false);
    expect(entry().withdrawals).toBeUndefined();
    expect(play(actor, { operation: 'resign' })).toBe(true);
    expect(play(actor, { operation: 'resign' })).toBe(false);
    expect(warning()).toBe(false);
    expect(current()).toMatchObject({
      status: 'completed',
      outcomeReason: 'participant withdrew',
    });
    expect(entry().withdrawals).toEqual([{ person: actor, first: 2 }]);
    expect(members()).toContain(actor);
    const results = scores();
    expect(results.fixtures.map((f) => f.game?.id)).toEqual([
      previous,
      undefined,
    ]);
    for (const row of results.players) {
      expect(row.points).toBe(first.includes(row.person) ? 1 : 0);
      expect(row.withdrawn).toBe(row.person === actor);
    }
    expect(pair(table)).toBe(false);
    expect(start()).not.toContain(actor);
  }
);

test('a duel resignation still awards the win and keeps both players eligible', () => {
  const { start, play, warning, scores, entry } = tournament(2);
  start();
  expect(warning()).toBe(false);
  expect(play('bob', { operation: 'resign' })).toBe(true);
  expect(entry().withdrawals).toBeUndefined();
  expect(scores().players[0]).toMatchObject({ person: 'alice', points: 3 });
});

test('a round robin can replay its interrupted multiplayer fixture', () => {
  const { start, play, warning, entry } = tournament(3, false);
  const first = start();
  expect(warning()).toBe(false);
  expect(play('bob', { operation: 'resign' })).toBe(true);
  expect(entry().withdrawals).toBeUndefined();
  expect(start()).toEqual(first);
});

test('resigning at the cutoff ends the game without changing the closed roster', () => {
  const { start, play, entry, current } = tournament(4);
  start();
  expect(play('alice', { operation: 'resign' }, entry().endsAt)).toBe(true);
  expect(entry().withdrawals).toBeUndefined();
  expect(current().outcomeReason).toBe('participant withdrew');
});
