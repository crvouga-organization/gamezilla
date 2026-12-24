import { expect, test } from 'bun:test';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import type { HarnessGame } from '@product/game-session-harness/harness-game';
import {
  ChangeTournament,
  tournamentRevision,
} from '@product/game-session-shared/space-tournament';
import { arenaRoom } from './arena-room';
import { present } from './present-value';

const people = ['alice', 'bob', 'carol', 'dan', 'eve'];

function startArena(variant: HarnessGame) {
  const room = arenaRoom(variant, people);
  const { send, entry, scores } = room;
  send(
    'alice',
    ChangeTournament({
      operation: 'create',
      game: variant.shared.id,
      format: 'arena',
      durationMinutes: 15,
    })
  );
  const { id, seats } = entry();
  for (const actor of people.slice(1, seats + 1))
    send(actor, ChangeTournament({ operation: 'join', id }));
  function fence(operation: 'start' | 'close') {
    send(
      'alice',
      ChangeTournament({ operation, id, expected: tournamentRevision(entry()) })
    );
  }
  fence('start');
  function change(
    actor: string,
    operation: 'pause' | 'resume',
    accepted = true
  ) {
    const revision = entry().pauseRevision ?? 0;
    send(actor, ChangeTournament({ operation, id, revision }), accepted);
  }
  function next() {
    const { fixtures, players } = scores();
    const pending = fixtures.filter((f) => !f.game);
    expect(pending).toHaveLength(1);
    const table = present(pending[0], 'pending table').people;
    expect(table).toHaveLength(seats);
    expect(new Set(table).size).toBe(seats);
    for (const row of players)
      if (row.paused || row.withdrawn) expect(table).not.toContain(row.person);
    return table;
  }
  return { ...room, change, next, fence, id, seats };
}

type Arena = ReturnType<typeof startArena>;

function startTable(arena: Arena, players: string[]) {
  const { pair, current, ready, play } = arena;
  pair(players);
  const table = current();
  expect(table.tournamentSeats).toEqual(players);
  ready();
  play('alice', { operation: 'start' });
  const active = current();
  expect(active.status).toBe('active');
  expect(active.sides.map((side) => active[side].person)).toEqual(players);
}

function replacePausedWinner(arena: Arena) {
  const { next, pair, change, scores, current } = arena;
  const stale = next();
  expect(stale).toContain('alice');
  change('alice', 'pause');
  expect(scores().players[0]).toMatchObject({
    person: 'alice',
    points: 3,
    paused: true,
  });
  pair(stale, false);
  const replacement = next();
  expect(replacement).not.toContain('alice');
  pair(
    replacement.map(() => 'bob'),
    false
  );
  startTable(arena, replacement);
  change('bob', 'pause', false);
  change('alice', 'resume');
  expect(next()).toEqual(replacement);
  expect(current().tournamentSeats).toEqual(replacement);
  expect(current().white.person).toBe('bob');
  return arena.finishTable().id;
}

function finalTable(arena: Arena) {
  const { next, pair, change, send, scores, id } = arena;
  expect(next()).toContain('alice');
  change('bob', 'pause');
  send('bob', ChangeTournament({ operation: 'withdraw', id }));
  change('bob', 'resume', false);
  const restored = next();
  expect(restored).not.toContain('bob');
  expect(restored).toContain('alice');
  pair(
    restored.map((person) => (person === 'alice' ? 'bob' : person)),
    false
  );
  change('alice', 'pause');
  expect(scores().fixtures.every((f) => f.game)).toBe(true);
  pair(restored, false);
  change('alice', 'resume');
  expect(next()).toEqual(restored);
  startTable(arena, restored);
  const third = arena.finishTable().id;
  if (arena.seats === 2) expect(next()).toEqual(restored.toReversed());
  else expect(next()).not.toContain('bob');
  return third;
}

for (const variant of HARNESS_GAMES) {
  test(variant.shared.id +
    ' replays Arena standings and preserves seats through a pause, return and withdrawal', () => {
    const arena = startArena(variant);
    startTable(arena, arena.next());
    const first = arena.finishTable().id;
    const second = replacePausedWinner(arena);
    const third = finalTable(arena);
    const before = arena.scores();
    expect(arena.replay()).toEqual(before);
    arena.fence('close');
    const archived = arena.replay();
    expect(archived.finished).toBe(true);
    expect(archived.players).toEqual(before.players);
    expect(archived.fixtures.map((f) => f.game?.id)).toEqual([
      first,
      second,
      third,
    ]);
    expect(archived.players.find((row) => row.person === 'bob')).toMatchObject({
      points: 3,
      withdrawn: true,
    });
    expect(archived.players.reduce((sum, row) => sum + row.points, 0)).toBe(9);
  }, 30_000);
}
