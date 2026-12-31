import { expect, test } from 'bun:test';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import {
  chess960Start,
  isChess960,
} from '@product/chess-rules-shared/chess960-position';
import { playMultiplayerMove } from '@product/game-matchmaking-shared/game';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  matchPresetPosition,
  offeredMatchChoices,
} from '@product/game-matchmaking-shared/match-choice';
import { playGameSessionMove } from '@product/game-session-shared/game-session-play';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { present } from './present-value';
import { tournamentRoom, tournamentRules } from './tournament-room';

const STANDARD = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const CASTLE_READY = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 9';
const rules = tournamentRules.byId('chess');

function friends(choice?: string) {
  const table = tournamentRoom(['alice', 'bob', 'carol']);
  table.play('alice', { operation: 'create', game: 'chess', mode: 'vs-human' });
  if (choice !== undefined) table.play('alice', { operation: 'rules', choice });
  table.play('bob', { operation: 'claim', side: 'black' });
  return table;
}

function begin(table: ReturnType<typeof friends>) {
  for (const person of ['alice', 'bob'])
    table.play(person, { operation: 'ready' });
  table.play('alice', { operation: 'start' });
  return table.current();
}

function legalMove(game: GameSession) {
  const turns = present(tournamentRules.turnsForPosition(game.fen), 'rules');
  return present(turns.legal(game.fen)[0], 'a legal move');
}

function playOn(table: ReturnType<typeof friends>, plies: number) {
  for (let ply = 0; ply < plies; ply += 1) {
    const game = table.current();
    const { person } = game[game.turn];
    table.play(person, { operation: 'move', uci: legalMove(game), ply });
  }
}

test('two friends agree Chess960 before the game and keep one start through every move', () => {
  const table = friends('chess960');
  const start = chess960Start(table.current().fen);
  expect(start).not.toBeNull();
  begin(table);
  playOn(table, 12);
  const game = table.current();
  expect(game.moves).toHaveLength(12);
  expect(chess960Start(game.fen)).toBe(start);
});

for (const [played, other] of [
  ['chess960', 'standard'],
  ['standard', 'chess960'],
] as const)
  test(`nobody can switch a ${played} game to ${other} once it has started`, () => {
    const table = friends(played);
    begin(table);
    for (const plies of [0, 3]) {
      playOn(table, plies);
      const before = table.current();
      for (const person of ['alice', 'bob', 'carol']) {
        table.play(person, { operation: 'rules', choice: other }, false);
        table.play(
          person,
          { operation: 'create', game: 'chess', mode: 'vs-human' },
          false
        );
      }
      expect(table.current()).toEqual(before);
    }
  });

test('only the host chooses the rules, and both players confirm a change of rules', () => {
  const table = friends();
  for (const person of ['bob', 'carol'])
    table.play(person, { operation: 'rules', choice: 'chess960' }, false);
  expect(table.current().fen).toBe(STANDARD);
  table.play('bob', { operation: 'ready' });
  expect(table.current().ready).toContain('black');
  table.play('alice', { operation: 'rules', choice: 'chess960' });
  expect(table.current().ready).toEqual([]);
  table.play('alice', { operation: 'start' }, false);
});

test('a choice of rules names no start, so nobody picks the one they prepared', () => {
  const table = friends();
  const before = table.current();
  for (const choice of [
    '518',
    '960:518',
    'chess960:518',
    'chess960 ',
    'Chess960',
    'three-check',
    STANDARD,
  ])
    table.play('alice', { operation: 'rules', choice }, false);
  expect(table.current()).toEqual(before);
});

test('a Chess960 game refuses moves of another game, and the wrong player', () => {
  const table = friends('chess960');
  begin(table);
  const before = table.current();
  for (const uci of ['e1g1', 'O-O', 'e2e5', 'a1a1', '960:518', STANDARD])
    table.play('alice', { operation: 'move', uci, ply: 0 }, false);
  table.play(
    'bob',
    { operation: 'move', uci: legalMove(before), ply: 0 },
    false
  );
  expect(table.current()).toEqual(before);
});

test('a stored game whose start or variant was altered is not played on', () => {
  const table = friends('chess960');
  begin(table);
  playOn(table, 4);
  const game = table.current();
  const other = chess960Start(game.fen) === 0 ? 1 : 0;
  for (const fen of [
    game.fen.replace(/960:\d+$/, `960:${other}`),
    game.fen
      .split(' ')
      .slice(0, 6)
      .map((field, index) => (index === 2 ? '-' : field))
      .join(' '),
  ])
    expect(() =>
      playGameSessionMove(
        { ...game, fen },
        legalMove(game),
        10,
        tournamentRules
      )
    ).toThrow();
});

test('a rematch keeps Chess960 and deals a new start', () => {
  const table = friends('chess960');
  begin(table);
  playOn(table, 2);
  const first = table.current();
  table.play('alice', { operation: 'resign' });
  table.play('alice', { operation: 'rematch' });
  if (table.current().id === first.id)
    table.play('bob', { operation: 'rematch' });
  const next = table.current();
  expect(next.id).not.toBe(first.id);
  expect(isChess960(next.fen)).toBe(true);
  expect(chess960Start(next.fen)).not.toBe(chess960Start(first.fen));
});

test('a game against the computer is played by Chess960 when chosen', () => {
  const table = tournamentRoom(['alice']);
  table.play('alice', { operation: 'create', game: 'chess', mode: 'vs-bot' });
  table.play('alice', { operation: 'rules', choice: 'chess960' });
  table.play('alice', { operation: 'ready' });
  table.play('alice', { operation: 'start' });
  const game = table.current();
  expect(game.status).toBe('active');
  expect(isChess960(game.fen)).toBe(true);
  table.play('alice', { operation: 'rules', choice: 'standard' }, false);
});

test('every matched and rated chess game starts from the standard position', () => {
  const offered = offeredMatchChoices(tournamentRules).filter(
    ({ id }) => tournamentRules.forControl(id).id === 'chess'
  );
  expect(offered.length).toBeGreaterThan(0);
  for (const { id } of offered)
    expect(
      matchPresetPosition(tournamentRules, id) ?? rules.initial(),
      id
    ).toBe(STANDARD);
  expect(rules.matchedInitial).toBeUndefined();
  expect(rules.configuration?.restart(CASTLE_READY)).toBe(STANDARD);
});

test('a matched game takes standard castling and refuses the Chess960 way', () => {
  const match: MultiplayerGame = {
    id: 'match',
    white_id: 'alice',
    black_id: 'bob',
    turn: 'alice',
    fen: CASTLE_READY,
    pgn: '',
    revision: 0,
    outcome: 'ongoing',
    reason: null,
    time_control: null,
    white_ms: null,
    black_ms: null,
    clock_at_ms: null,
    paused_at_ms: null,
    draw_offer_by: null,
    rematch_offer_by: null,
    rematch_of: null,
    white_rating: null,
    black_rating: null,
    white_rating_diff: null,
    black_rating_diff: null,
    setup_ready: null,
  };
  const send = (uci: string) =>
    playMultiplayerMove(
      match,
      { actorId: 'alice', revision: 0, uci, nowMs: 0 },
      tournamentRules
    ).game.fen;
  for (const uci of ['e1h1', 'e1a1', 'chess960'])
    expect(() => send(uci)).toThrow(MutationError);
  expect(isChess960(send('e1g1'))).toBe(false);
});
