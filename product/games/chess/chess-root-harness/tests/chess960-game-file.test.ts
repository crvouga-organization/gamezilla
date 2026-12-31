import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { PortableGame } from '@platform/turn-game-shared/game-presentation';
import { chessRules } from '@product/chess-match-shared/chess-rules';
import { castlingLine } from '@product/chess-root-harness/chess960-lines';
import {
  chess960Fen,
  chess960Initial,
} from '@product/chess-rules-shared/chess960-position';
import { readNotation } from '@product/chess-rules-shared/notation';
import { historyPgn } from '@product/chess-study-client/history-pgn';
import fc from 'fast-check';

function playedGame(start: number, picks: readonly number[]): PortableGame {
  const actions: string[] = [];
  let position = chess960Initial(start);
  for (const pick of picks) {
    const legal = chessRules.legal(position);
    const action = present(legal[pick % legal.length], 'a legal move');
    const played = present(
      chessRules.play(position, action, '', actions),
      `${action} in ${position}`
    );
    actions.push(action);
    position = played.position;
    if (played.winner !== null) break;
  }
  return finished(position, actions);
}

function finished(position: string, actions: readonly string[]): PortableGame {
  return {
    position,
    moves: chessRules.moves(position, '', actions),
    result: 'won',
    winners: ['black'],
    endedAt: '2026-12-31T00:00:00Z',
  };
}

function castledGame(start: number): PortableGame {
  const { moves, castle } = castlingLine(chess960Initial(start));
  const actions = [...moves, castle];
  return finished(
    chessRules.replay(actions, actions.length, chess960Initial(start)),
    actions
  );
}

function reopened(game: PortableGame): PortableGame {
  return present(historyPgn.read(historyPgn.write(game)), 'a reopened game');
}

function expectSameGame(read: PortableGame, played: PortableGame) {
  expect(read.position).toBe(played.position);
  expect(read.winners).toEqual(played.winners);
  expect(
    read.moves.map(({ action, label, before, after }) => ({
      action,
      label,
      before,
      after,
    }))
  ).toEqual(
    played.moves.map(({ action, label, before, after }) => ({
      action,
      label,
      before,
      after,
    }))
  );
}

test('a downloaded Chess960 game opens as the same game', () => {
  assertProperty(
    'Chess960 file round trip',
    fc.property(
      fc.integer({ min: 0, max: 959 }),
      fc.array(fc.nat(), { maxLength: 40 }),
      (start, picks) => {
        const played = playedGame(start, picks);
        expectSameGame(reopened(played), played);
      }
    ),
    { maxRuns: 30 }
  );
});

test.each([0, 518, 692, 959])(
  'a castle from start %i keeps its squares in the file',
  (start) => {
    const played = castledGame(start);
    expect(played.moves.at(-1)?.label).toMatch(/^O-O/);
    expectSameGame(reopened(played), played);
  }
);

test('the file names Chess960 and its start in the form other readers use', () => {
  const played = castledGame(692);
  const file = historyPgn.write(played);
  expect(file).toContain('[Variant "Chess960"]');
  expect(file).toContain(`[FEN "${chess960Fen(chess960Initial(692))}"]`);
  expect(file).not.toContain('960:');
  expect(file.startsWith('[Event ')).toBe(true);
  const line = present(readNotation(file, 2048), 'a Chess960 line');
  expect(line.variant).toBe('Chess960');
  expect([...line.actions]).toEqual(
    played.moves.map((move) => move.action ?? '')
  );
});

test('a Chess960 file from elsewhere opens on its main line', () => {
  const start = chess960Fen(chess960Initial(518)).replace('HAha', 'KQkq');
  const file = [
    '[Event "Casual game"]',
    '[White "River"]',
    '[Variant "Chess960"]',
    `[FEN "${start}"]`,
    '[Result "1-0"]',
    '',
    '1. e4 { [%clk 0:05:00] } 1... e5 2. Nf3?! (2. f4 exf4) 2... Nc6 $1',
    '3. Bc4 Bc5 4. O-O 1-0',
  ].join('\n');
  const game = present(historyPgn.read(file), 'a game from elsewhere');
  expect(game.moves.map((move) => move.action)).toEqual([
    'e2e4',
    'e7e5',
    'g1f3',
    'b8c6',
    'f1c4',
    'f8c5',
    'e1h1',
  ]);
  expect(game.winners).toEqual(['white']);
  expect(historyPgn.write(game)).not.toContain('River');
});

test.each([
  ['no start position', '[Variant "Chess960"]\n\n1. e4 *'],
  [
    'a start that is not one of the 960',
    '[Variant "Chess960"]\n[FEN "krnbqbrn/pppppppp/8/8/8/8/PPPPPPPP/KRNBQBRN w GBgb - 0 1"]\n\n1. e4 *',
  ],
  [
    'an illegal castle',
    `[Variant "Chess960"]\n[FEN "${chess960Fen(chess960Initial(518))}"]\n\n1. O-O *`,
  ],
  [
    'another variant',
    '[Variant "Atomic"]\n[FEN "' +
      chess960Fen(chess960Initial(518)) +
      '"]\n\n1. e4 *',
  ],
])('a file with %s does not open', (_, file) => {
  expect(historyPgn.read(file)).toBeNull();
});
