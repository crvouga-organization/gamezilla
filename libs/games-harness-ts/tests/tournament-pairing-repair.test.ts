import { expect, test } from 'bun:test';
import {
  competitiveGame,
  tournamentResults,
} from '@libs/game-session-shared-ts/competition-results';
import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import { ChangeGameSession } from '@libs/game-session-shared-ts/game-session-commands';
import {
  GameSessionsAttr,
  gameSessionStartable,
} from '@libs/game-session-shared-ts/game-session-state';
import {
  ChangeTournament,
  type Tournament,
  TournamentsAttr,
} from '@libs/game-session-shared-ts/space-tournament';
import { HARNESS_GAMES } from '@libs/games-harness-ts/harness-games';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import { createSpaceModule } from '@libs/spaces-shared-ts/space-module';
import type { Message } from '@pkgs/message-shared-ts/message';
import { assertRoomModuleName } from '@pkgs/room-root-shared-ts/types';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { present } from './present-value';

const games = HARNESS_GAMES.map((item) => item.shared);
const rules = createTurnGames(games.map((item) => item.registration));
const room = createSpaceModule(assertRoomModuleName('pairing-repair'), games, {
  now: () => 0,
  random: () => 0,
  authority: true,
});

function tournamentRoom(entry: Tournament) {
  let state = {
    ...room.initial(),
    ...TournamentsAttr([entry]),
    ...SpaceMembersRoomAttr.seats(
      Object.fromEntries(
        [...entry.players, 'eve'].map((p) => [p, { joinedAt: '2026-01-01' }])
      )
    ),
  };
  let sequence = 0;
  const sessions = () => GameSessionsAttr.from(state);
  const current = () => present(sessions().current, 'table');
  function send(actor: string, payload: Message, accepted: boolean) {
    const ts = ++sequence;
    const result = room.decide(state, { id: 'step-' + ts, ts, payload }, actor);
    expect(result.ok).toBe(accepted);
    if (result.ok) state = result.events.reduce(room.reduce, state);
  }
  function play(actor: string, input: GameSessionInput, accepted = true) {
    const table = sessions().current;
    send(
      actor,
      ChangeGameSession({
        ...input,
        gameId: table?.id ?? null,
        revision: table?.revision ?? 0,
      }),
      accepted
    );
  }
  function replaceCup() {
    state = { ...state, ...TournamentsAttr([{ ...entry, id: 'other-cup' }]) };
  }
  return { send, play, current, sessions, replaceCup };
}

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
  const { send, play, current, sessions, replaceCup } = tournamentRoom(entry);
  function pair() {
    send(
      'alice',
      ChangeTournament({
        operation: 'pair',
        id: entry.id,
        players: ['alice', 'bob'],
        previous: null,
      }),
      true
    );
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
    const results = tournamentResults(entry, sessions(), (fen) =>
      competitiveGame(rules, fen)
    );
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
