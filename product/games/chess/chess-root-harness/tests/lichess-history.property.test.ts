import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import { parseLichessGame } from '@product/chess-history-client/lichess-import';
import {
  decodeChessHistory,
  encodeChessHistory,
} from '@product/chess-history-shared/history-codec';
import { replayChess } from '@product/chess-match-shared/chess-line';
import { historyPgn } from '@product/chess-study-client/history-pgn';
import { studyPgnReader } from '@product/chess-study-client/study-pgn-jobs';
import { Chess } from 'chess.js';
import fc from 'fast-check';

function game(choices: number[]) {
  const board = new Chess();
  board.setHeader('Site', 'https://lichess.org/game/Abcd0123');
  board.setHeader('White', 'River');
  board.setHeader('Black', 'Pine');
  board.setHeader('Date', '2026.12.30');
  board.setHeader('Result', '1-0');
  for (const choice of choices) {
    const legal = board.moves();
    const move = legal[choice % legal.length];
    if (!move) break;
    board.move(move);
  }
  return board;
}

test('public PGN round trips legal lines including the final position', () => {
  assertProperty(
    'PGN round trip',
    fc.property(
      fc.array(fc.nat(), { minLength: 1, maxLength: 24 }),
      (choices) => {
        const board = game(choices);
        const parsed = parseLichessGame(studyPgnReader, board.pgn());
        if (typeof parsed === 'string') throw new Error(parsed);
        const encoded = encodeChessHistory({
          startFen: parsed.line.position,
          moves: parsed.line.actions,
        });
        if (!encoded.ok) throw new Error(encoded.error.message);
        const decoded = decodeChessHistory(encoded.value);
        if (!decoded.ok) throw new Error(decoded.error.message);
        expect(decoded.value.finalFen).toBe(board.fen());
        expect(decoded.value.moves.map((move) => move.uci)).toEqual([
          ...parsed.line.actions,
        ]);
        const file = historyPgn.read(board.pgn());
        if (!file) throw new Error('Expected a playable file');
        const anonymous = historyPgn.write(file);
        expect(anonymous).not.toMatch(/River|Pine|Abcd0123/);
        const reopened = historyPgn.read(anonymous);
        expect(reopened?.position).toBe(decoded.value.finalFen);
        expect(reopened?.moves.map((move) => move.action)).toEqual([
          ...parsed.line.actions,
        ]);
        const replay = new Chess(parsed.line.position);
        for (const move of parsed.line.actions) replay.move(move);
        expect(replay.fen()).toBe(board.fen());
        expect(
          replayChess(parsed.line.actions, parsed.line.actions.length)
        ).toBe(board.fen());
        expect(replay.history()).toEqual(board.history());
      }
    ),
    { seed: 83173, numRuns: 40 }
  );
});

test('arbitrary text and malformed movetext never throw or save an unfinished game', () => {
  const pgn = game([2, 1, 3]).pgn();
  assertProperty(
    'Malformed PGN',
    fc.property(fc.string(), (text) => {
      parseLichessGame(studyPgnReader, text);
      parseLichessGame(studyPgnReader, pgn.replace(/1\. .*/, text));
      expect(parseLichessGame(studyPgnReader, pgn + text + ' *')).toBe(
        'invalid'
      );
    }),
    { seed: 83174 }
  );
  expect(
    parseLichessGame(studyPgnReader, pgn.replace(/1\. .*/, '1. e5 1-0'))
  ).toBe('invalid');
});
