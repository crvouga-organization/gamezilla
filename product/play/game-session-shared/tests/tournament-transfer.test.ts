import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import type { Message } from '@platform/message-shared/message';
import { ROOM_PRESENCE_IDENTITY } from '@platform/room-shared/builtin';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import { assertRoomModuleName } from '@platform/room-shared/types';
import { GAME_SIDES } from '@platform/turn-game-shared/game-rules';
import { GamesRoomAttr } from '@product/spaces-shared/games';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { createSpaceModule } from '@product/spaces-shared/space-module';
import {
  ApplySpaceMembership,
  ObserveSpacePresence,
} from '@product/spaces-shared/space-service-command';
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

function transferModule(seats: number, canWin: boolean) {
  const definition = defineGame({
    rules: {
      ...rules,
      sides: GAME_SIDES.slice(0, seats),
      canWin: () => canWin,
    },
    capabilities: { 'vs-human': {} },
    turnAutomation: { choose: () => 'advance-token', perform: async () => {} },
  });
  return createSpaceModule(
    assertRoomModuleName('transfer-room'),
    [definition],
    { now: () => 0, random: () => 0, authority: true }
  );
}

function transferRoom(players: string[], canWin = true) {
  const module = transferModule(players.length, canWin);
  let state = { ...module.initial(), ...GamesRoomAttr.selected(rules.id) };
  let ts = 0;
  function deliver(actor: string, payload: Message) {
    ts += 1;
    const result = module.decide(
      state,
      { id: 'cmd-' + ts, ts, payload },
      actor
    );
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    state = result.events.reduce(module.reduce, state);
  }
  const games = () => GameSessionsAttr.from(state);
  const current = () => present(games().current, 'current game');
  const cup = () => present(TournamentsAttr.from(state)[0], 'tournament');
  function send(actor: string, input: GameSessionInput) {
    const game = games().current;
    deliver(
      actor,
      ChangeGameSession({
        ...input,
        gameId: game?.id ?? null,
        revision: game?.revision ?? 0,
      })
    );
  }
  const members = [...new Set(['alice', ...players])];
  for (const memberId of members)
    deliver(
      ROOM_SERVICE_IDENTITY,
      ApplySpaceMembership({ memberId, change: 'joined' })
    );
  function host(hostMemberId: string) {
    deliver(
      ROOM_PRESENCE_IDENTITY,
      ObserveSpacePresence({ present: members, hostMemberId })
    );
    expect(SpaceMembersRoomAttr.hostMemberId.from(state)).toBe(hostMemberId);
  }
  host('alice');
  function transferAndLeave() {
    host('bob');
    deliver(
      ROOM_SERVICE_IDENTITY,
      ApplySpaceMembership({ memberId: 'alice', change: 'left' })
    );
  }
  return { deliver, send, current, games, cup, transferAndLeave };
}

function fixture(players: string[], canWin = true) {
  const room = transferRoom(players, canWin);
  const { deliver, send, current, cup } = room;
  deliver('alice', ChangeTournament({ operation: 'create', game: rules.id }));
  const { id } = cup();
  if (!players.includes('alice'))
    deliver('alice', ChangeTournament({ operation: 'leave', id }));
  for (const person of players)
    if (person !== 'alice')
      deliver(person, ChangeTournament({ operation: 'join', id }));
  deliver(
    'alice',
    ChangeTournament({
      operation: 'start',
      id,
      expected: tournamentRevision(cup()),
    })
  );
  deliver(
    'alice',
    ChangeTournament({ operation: 'pair', id, players, previous: null })
  );
  for (const side of current().sides) {
    const seat = current()[side];
    if (seat.kind === 'invitation')
      send(seat.person, { operation: 'accept', side });
  }
  for (const person of players) send(person, { operation: 'ready' });
  send('alice', { operation: 'start' });
  expect(current()).toMatchObject({
    creator: 'alice',
    status: 'active',
    tournamentId: id,
  });
  return room;
}

test('a playing creator who transfers hosting and leaves concedes the fixture', () => {
  const room = fixture(['bob', 'alice']);
  room.transferAndLeave();
  expect(room.current()).toMatchObject({
    status: 'completed',
    outcome: 'white wins by resignation',
  });
  const result = tournamentResults(room.cup(), room.games(), () => rules.id);
  expect(result.finished).toBe(true);
  expect(result.players.map(({ person, points }) => [person, points])).toEqual([
    ['bob', 3],
    ['alice', 0],
  ]);
});

test('creator departure draws when the opponent cannot win', () => {
  const room = fixture(['alice', 'bob'], false);
  room.transferAndLeave();
  expect(room.current()).toMatchObject({
    status: 'completed',
    outcome: 'draw',
    outcomeReason: '',
  });
});

test('a playing creator leaving a multiplayer fixture follows the withdrawal rule', () => {
  const room = fixture(['alice', 'bob', 'carol', 'dave']);
  room.transferAndLeave();
  expect(room.current()).toMatchObject({
    status: 'completed',
    outcome: 'draw',
    outcomeReason: 'participant withdrew',
  });
  const table = tournamentResults(room.cup(), room.games(), () => rules.id);
  expect(table.finished).toBe(true);
  expect(table.fixtures).toEqual([]);
  expect(table.players.every((p) => p.points === 0 && !p.results.length)).toBe(
    true
  );
  expect(table.players.filter((p) => p.withdrawn).map((p) => p.person)).toEqual(
    ['alice']
  );
});

for (const players of [
  ['bob', 'carol'],
  ['bob', 'carol', 'dave', 'eve'],
]) {
  test(
    'a spectator creator can leave a ' +
      players.length +
      '-player fixture without interrupting play',
    () => {
      const room = fixture(players);
      const before = room.current();
      room.transferAndLeave();
      expect(room.current()).toEqual(before);
      room.send('bob', { operation: 'move', uci: 'advance-token', ply: 0 });
      expect(room.current().moves).toHaveLength(1);
    }
  );
}

test('leaving after host transfer still cancels the creator’s casual game', () => {
  const room = transferRoom(['alice', 'bob']);
  room.send('alice', { operation: 'create', mode: 'vs-human' });
  room.send('bob', { operation: 'claim', side: 'black' });
  for (const person of ['alice', 'bob'])
    room.send(person, { operation: 'ready' });
  room.send('alice', { operation: 'start' });
  room.transferAndLeave();
  expect(room.current().status).toBe('cancelled');
});
