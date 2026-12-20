import { expect, test } from 'bun:test';
import { gameSessionStartable } from '@libs/game-session-shared-ts/game-session-state';
import type { Tournament } from '@libs/game-session-shared-ts/space-tournament';
import { tournamentRoom } from './tournament-room';

function swiss(game: string, options?: string[]) {
  const entry: Tournament = {
    id: 'cup',
    game,
    options,
    format: 'swiss',
    players: ['alice', 'bob', 'carol', 'dan'],
    seats: 2,
    createdAt: 0,
    first: 0,
    limit: null,
  };
  const room = tournamentRoom([...entry.players, 'eve']);
  const { play, current } = room;
  room.setTournament(entry);
  function replaceCup() {
    room.setTournament({ ...entry, id: 'other-cup' });
  }
  function pair() {
    room.pair(['alice', 'bob']);
    play('bob', { operation: 'accept', side: 'black' });
    expect(current().tournamentPairing).toBe(entry.id);
    expect(current().tournamentSeats).toEqual(['alice', 'bob']);
  }
  function start(accepted: boolean) {
    for (const side of current().sides)
      play(current()[side].person, { operation: 'ready' });
    const before = current();
    expect(gameSessionStartable(before)).toBe(true);
    play('alice', { operation: 'start' }, accepted);
    if (!accepted) expect(current()).toEqual(before);
    else expect(current().status).toBe('active');
  }
  function score() {
    start(true);
    expect(current().tournamentId).toBe(entry.id);
    play('bob', { operation: 'resign' });
    const results = room.scores();
    expect(results.fixtures[0]?.game?.id).toBe(current().id);
    expect(results.players.find((p) => p.person === 'alice')?.points).toBe(3);
  }
  return { pair, play, current, start, score, replaceCup };
}

test('a fixed Pop Out pairing rejects swapping the Swiss seat order', () => {
  const table = swiss('connect-four', ['pop-out']);
  table.pair();
  table.play('alice', { operation: 'swap' }, false);
  table.score();
});

test('only the assigned player can reclaim a Swiss seat without fixed settings', () => {
  const table = swiss('connect-four');
  table.pair();
  table.play('bob', { operation: 'release', side: 'black' });
  table.play(
    'alice',
    { operation: 'invite', side: 'black', person: 'eve' },
    false
  );
  table.play('alice', { operation: 'local', side: 'black' }, false);
  table.play('alice', { operation: 'close', side: 'black' }, false);
  table.play('eve', { operation: 'claim', side: 'black' }, false);
  table.play('carol', { operation: 'claim', side: 'black' }, false);
  table.play('bob', { operation: 'claim', side: 'black' });
  table.score();
});

test('a stale pairing cannot start in another cup with the same fixture', () => {
  const table = swiss('connect-four');
  table.pair();
  table.replaceCup();
  table.start(false);
});

test('a paired Pong game must leave cooperative mode before starting', () => {
  const table = swiss('pong');
  table.pair();
  table.play('alice', { operation: 'rules', choice: 'scoring=survival' });
  table.start(false);
  table.play('alice', { operation: 'rules', choice: 'scoring=rally' });
  table.score();
});

test('a casual game with a non-entrant can start during the same Swiss round', () => {
  const table = swiss('connect-four');
  table.play('alice', {
    operation: 'create',
    game: 'connect-four',
    mode: 'vs-human',
  });
  table.play('eve', { operation: 'claim', side: 'black' });
  table.start(true);
  expect(table.current().tournamentPairing).toBeUndefined();
  expect(table.current().tournamentId).toBeUndefined();
});
