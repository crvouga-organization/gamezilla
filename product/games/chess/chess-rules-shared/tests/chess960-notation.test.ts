import { expect, test } from 'bun:test';
import {
  chess960Fen,
  chess960FromFen,
  chess960Initial,
} from '@product/chess-rules-shared/chess960-position';
import {
  applySan,
  uciFromSan,
} from '@product/chess-rules-shared/move-notation';

const READY = '4k3/8/8/8/8/8/8/R3K2R w HA - 0 9 960:518';

test('a start is recognized from its plain position, from the first to the last', () => {
  for (let start = 0; start < 960; start += 7) {
    const initial = chess960Initial(start);
    expect(chess960FromFen(chess960Fen(initial))).toBe(initial);
  }
});

test('a start is recognized when castling is written as KQkq', () => {
  const initial = chess960Initial(692);
  const [placement] = initial.split(' ');
  expect(chess960FromFen(`${placement} w KQkq - 0 1`)).toBe(initial);
});

test.each([
  ['no position', ''],
  [
    'a king outside its rooks',
    'krnbqbrn/pppppppp/8/8/8/8/PPPPPPPP/KRNBQBRN w KQkq - 0 1',
  ],
  ['Black to move', chess960Fen(chess960Initial(692)).replace(' w ', ' b ')],
  [
    'a castling right missing',
    chess960Fen(chess960Initial(518)).replace('HAha', 'Hha'),
  ],
  ['a game under way', chess960Fen(READY)],
])('%s is not a start', (_, fen) => {
  expect(chess960FromFen(fen)).toBeNull();
});

test('written Chess960 moves are played and keep the start number', () => {
  expect(applySan(READY, ' O-O ')).toEqual({
    uci: 'e1h1',
    san: 'O-O',
    fen: '4k3/8/8/8/8/8/8/R4RK1 b - - 1 9 960:518',
  });
  expect(uciFromSan(READY, 'O-O-O')).toBe('e1a1');
  expect(applySan(READY, 'Rh8+')).toEqual({
    uci: 'h1h8',
    san: 'Rh8+',
    fen: '4k2R/8/8/8/8/8/8/R3K3 b A - 1 9 960:518',
  });
});

test.each([
  ['a castle without the right to it', READY.replace(' HA ', ' A '), 'O-O'],
  ['an illegal move', READY, 'Ke3'],
  ['text that is no move', READY, 'hello'],
  ['a position nobody can read', 'nothing w - - 0 1 960:518', 'Ke2'],
])('%s is refused', (_, fen, san) => {
  expect(applySan(fen, san)).toBeNull();
});
