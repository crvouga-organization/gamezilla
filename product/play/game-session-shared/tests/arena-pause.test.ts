import { expect, test } from 'bun:test';
import { ApplySpaceMembership } from '@libs/spaces-shared-ts/space-service-command';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import { tournamentResults } from '../src/competition-results';
import { GameSessionsAttr } from '../src/game-session-state';
import {
  ChangeTournament,
  type TournamentRequest,
  TournamentsAttr,
  tournamentRevision,
} from '../src/space-tournament';
import { fourSeatRoom, PEOPLE } from './four-seat-room';

function registration(arena = true, room = fourSeatRoom()) {
  function send(actor: string, request: TournamentRequest, at = 0) {
    return room.deliver(actor, ChangeTournament(request), at).ok;
  }
  const join = ApplySpaceMembership({ memberId: 'eve', change: 'joined' });
  expect(room.deliver(ROOM_SERVICE_IDENTITY, join).ok).toBe(true);
  const options = arena ? { format: 'arena' as const, durationMinutes: 5 } : {};
  const game = 'four-seat-race';
  expect(send('alice', { operation: 'create', game, ...options })).toBe(true);
  const entry = () => present(TournamentsAttr.from(room.state())[0], 'event');
  const { id } = entry();
  for (const person of PEOPLE.slice(1))
    expect(send(person, { operation: 'join', id })).toBe(true);
  function change(
    actor: string,
    operation: 'pause' | 'resume',
    revision = entry().pauseRevision ?? 0,
    at = 0
  ) {
    return send(actor, { operation, id, revision }, at);
  }
  function fence(operation: 'start' | 'close') {
    const expected = tournamentRevision(entry());
    expect(send('alice', { operation, id, expected })).toBe(true);
  }
  const games = () => GameSessionsAttr.from(room.state());
  const scores = () => tournamentResults(entry(), games(), () => game);
  function pair(players: string[]) {
    const previous = games().current?.id ?? null;
    return send('alice', { operation: 'pair', id, previous, players });
  }
  const next = () =>
    present(
      scores().fixtures.find((f) => !f.game),
      'pairing'
    ).people;
  return { room, id, entry, send, fence, change, scores, next, pair };
}

type Event = ReturnType<typeof registration>;

function startTable({ room }: Event) {
  const { current, send } = room;
  for (const side of current().sides) {
    const { person, kind } = current()[side];
    if (kind === 'invitation')
      expect(send(person, { operation: 'accept', side }).ok).toBe(true);
  }
  for (const side of current().sides)
    expect(send(current()[side].person, { operation: 'ready' }).ok).toBe(true);
  expect(send('alice', { operation: 'start' }).ok).toBe(true);
}

function draw({ room }: Event) {
  for (const [index, side] of room.current().sides.entries()) {
    const actor = room.current()[side].person;
    expect(room.send(actor, { operation: index ? 'agree' : 'offer' }).ok).toBe(
      true
    );
  }
  expect(room.current().outcome).toBe('draw');
  return room.current().id;
}

test('only registered players can pause a started, open Arena', () => {
  const { entry, fence, change, send } = registration();
  expect(change('bob', 'pause')).toBe(false);
  fence('start');
  expect(change('eve', 'pause')).toBe(false);
  expect(change('outsider', 'pause')).toBe(false);
  expect(send('bob', { operation: 'pause', id: 'other', revision: 0 })).toBe(
    false
  );
  expect(change('bob', 'pause')).toBe(true);
  fence('close');
  expect(entry().limit).toBe(0);
  expect(change('bob', 'resume')).toBe(false);
  expect(change('carol', 'pause')).toBe(false);
  const roundRobin = registration(false);
  roundRobin.fence('start');
  expect(roundRobin.change('bob', 'pause')).toBe(false);
});

test('pause and resume both stop at the exact Arena cutoff', () => {
  const { entry, fence, change } = registration();
  fence('start');
  const end = present(entry().endsAt, 'deadline');
  expect(change('bob', 'pause', 0, end - 1)).toBe(true);
  expect(change('bob', 'resume', 1, end)).toBe(false);
  expect(change('alice', 'pause', 1, end)).toBe(false);
  expect(entry().pauseRevision).toBe(1);
});

test('pausing and returning before a pairing still invalidates a pending close', () => {
  const { id, entry, fence, change, send, pair } = registration();
  fence('start');
  const expected = tournamentRevision(entry());
  expect(change('alice', 'pause')).toBe(true);
  expect(change('alice', 'resume')).toBe(true);
  expect(send('alice', { operation: 'close', id, expected })).toBe(false);
  expect(pair([...PEOPLE])).toBe(true);
});

test('repeated and stale requests cannot undo intervening player decisions', () => {
  const { entry, fence, change, scores, pair } = registration();
  fence('start');
  expect(change('bob', 'resume')).toBe(false);
  expect(change('bob', 'pause')).toBe(true);
  expect(entry().pauses).toEqual([{ person: 'bob', first: 0, limit: null }]);
  expect(pair([...PEOPLE])).toBe(false);
  expect(scores().fixtures).toEqual([]);
  expect(change('bob', 'pause')).toBe(false);
  expect(change('carol', 'pause', 0)).toBe(false);
  expect(change('carol', 'resume')).toBe(false);
  expect(change('carol', 'pause', 1)).toBe(true);
  expect(change('bob', 'resume', 1)).toBe(false);
  expect(change('bob', 'resume', 2)).toBe(true);
  expect(change('bob', 'resume')).toBe(false);
  expect(change('bob', 'pause', 0)).toBe(false);
  expect(scores().fixtures).toEqual([]);
  expect(change('carol', 'resume', 3)).toBe(true);
  expect(entry().pauseRevision).toBe(4);
  expect(pair([...PEOPLE])).toBe(true);
});

test('assigned seats cannot pause during invitations or play', () => {
  const event = registration();
  const { fence, pair, change } = event;
  fence('start');
  expect(pair([...PEOPLE])).toBe(true);
  expect(change('bob', 'pause')).toBe(false);
  expect(change('alice', 'pause')).toBe(false);
  startTable(event);
  expect(change('bob', 'pause')).toBe(false);
  draw(event);
  expect(change('bob', 'pause')).toBe(true);
});

test('a paused entrant can permanently withdraw and cannot return', () => {
  const { id, entry, fence, change, send, scores } = registration();
  fence('start');
  expect(change('bob', 'pause')).toBe(true);
  expect(send('bob', { operation: 'withdraw', id })).toBe(true);
  expect(entry().withdrawals).toEqual([{ person: 'bob', first: 0 }]);
  expect(change('bob', 'resume')).toBe(false);
  expect(change('bob', 'pause')).toBe(false);
  expect(scores().players.find((p) => p.person === 'bob')?.withdrawn).toBe(
    true
  );
});

test('late pauses and returns cannot invalidate an archive after withdrawals leave too few players', () => {
  const { id, entry, fence, change, send } = registration();
  expect(send('eve', { operation: 'join', id })).toBe(true);
  fence('start');
  expect(send('eve', { operation: 'withdraw', id })).toBe(true);
  expect(change('bob', 'pause')).toBe(true);
  const revision = entry().pauseRevision;
  expect(send('carol', { operation: 'withdraw', id })).toBe(true);
  const expected = tournamentRevision(entry());
  expect(change('bob', 'resume', revision, 1)).toBe(false);
  expect(change('alice', 'pause', revision, 2)).toBe(false);
  expect(entry().pauseRevision).toBe(revision);
  expect(tournamentRevision(entry())).toBe(expected);
  expect(send('alice', { operation: 'close', id, expected }, 3)).toBe(true);
});

test('returning during another table preserves its pairing and all scored games', () => {
  const room = fourSeatRoom();
  room.fill();
  expect(room.send('alice', { operation: 'cancel' }).ok).toBe(true);
  const event = registration(true, room);
  const { id, entry, fence, send, next, pair, change, scores } = event;
  expect(send('eve', { operation: 'join', id })).toBe(true);
  fence('start');
  expect(entry().first).toBe(1);
  expect(pair(next())).toBe(true);
  startTable(event);
  const first = draw(event);
  const previous = next();
  const person = present(
    previous.find((p) => p !== 'eve' && p !== 'alice'),
    'returning player'
  );
  expect(change(person, 'pause')).toBe(true);
  expect(entry().pauses).toEqual([{ person, first: 2, limit: null }]);
  expect(pair(previous)).toBe(false);
  const alternate = next();
  expect(alternate).not.toContain(person);
  expect(pair(alternate)).toBe(true);
  startTable(event);
  expect(change(person, 'resume')).toBe(true);
  expect(entry().pauses).toEqual([{ person, first: 2, limit: 3 }]);
  expect(next()).toEqual(alternate);
  const second = draw(event);
  expect(next()).toContain(person);
  expect(pair(next())).toBe(true);
  startTable(event);
  const third = draw(event);
  const results = scores();
  expect(results.fixtures.map((f) => f.game?.id)).toEqual([
    first,
    second,
    third,
    undefined,
  ]);
  expect(results.players.find((p) => p.person === person)).toMatchObject({
    withdrawn: false,
    points: 2,
  });
});
