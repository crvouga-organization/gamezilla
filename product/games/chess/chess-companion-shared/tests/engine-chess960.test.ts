import { expect, setDefaultTimeout, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import { moveUci } from '@product/chess-companion-shared/engine-move-code';
import {
  engineLegalMoves,
  isCapture,
} from '@product/chess-companion-shared/engine-moves';
import { EnginePosition } from '@product/chess-companion-shared/engine-position';
import { EngineSearch } from '@product/chess-companion-shared/engine-search';
import {
  board960,
  line960,
  start960,
} from '@product/chess-rules-shared/chess960';
import { Chess } from 'chess.js';
import fc from 'fast-check';

setDefaultTimeout(60_000);

function referenceMoves(fen: string): string[] {
  const line = present(line960(fen, []), `reference position ${fen}`);
  const ordinary = new Chess(board960(fen))
    .moves({ verbose: true })
    .map((move) => move.lan);
  return [...ordinary, ...line.castles.map((castle) => castle.uci)].sort();
}

test('all 960 starts offer exactly the opening moves of the reference rules', () => {
  for (let seed = 0; seed < 960; seed++) {
    const fen = start960(seed);
    const moves = engineLegalMoves(new EnginePosition(fen)).map(moveUci);
    expect(moves.toSorted(), fen).toEqual(referenceMoves(fen));
  }
});

type Wing = 'O-O' | 'O-O-O';

function onlyCastlers(seed: number, wing: Wing): string {
  const [placement = '', , rights = ''] = start960(seed).split(' ');
  const [short = '', long = ''] = rights.toLowerCase();
  const rook = 'abcdefgh'.indexOf(wing === 'O-O' ? short : long);
  const back = [...placement.slice(0, 8)]
    .map((piece, file) => (piece === 'k' || file === rook ? piece : '1'))
    .join('')
    .replace(/1+/g, (cleared) => String(cleared.length));
  const right = wing === 'O-O' ? short : long;
  return `${back}/pppppppp/8/8/8/8/PPPPPPPP/${back.toUpperCase()} w ${right.toUpperCase()}${right} - 0 1`;
}

function castlesFrom(seed: number, wing: Wing) {
  const fen = onlyCastlers(seed, wing);
  const position = new EnginePosition(fen);
  const home = new EnginePosition(fen);
  const [reference] = present(line960(fen, []), fen).castles;
  const { uci } = present(reference, `${wing} in ${fen}`);
  const move = present(
    engineLegalMoves(position).find((found) => moveUci(found) === uci),
    `${uci} in ${fen}`
  );
  const { fen: castled } = present(line960(fen, [uci]), 'the castle');
  const reached = new EnginePosition(castled);
  expect(isCapture(position, move)).toBe(false);
  expect(position.make(move)).toBe(true);
  expect(position.squares, fen).toEqual(reached.squares);
  expect(position.kings).toEqual(reached.kings);
  expect(position.castling).toBe(reached.castling);
  expect(castled.split('/')[7]).toStartWith(wing === 'O-O' ? '5RK1' : '2KR4');
  const replies = engineLegalMoves(position).map(moveUci);
  expect(replies.toSorted()).toEqual(referenceMoves(castled));
  position.unmake();
  expect(position.squares).toEqual(home.squares);
  expect(position.kings).toEqual(home.kings);
  expect([position.castling, position.high, position.low]).toEqual([
    home.castling,
    home.high,
    home.low,
  ]);
}

test.each(['O-O', 'O-O-O'] as const)(
  'every one of the 960 starts can castle %s and take it back',
  (wing) => {
    for (let seed = 0; seed < 960; seed++) castlesFrom(seed, wing);
  }
);

const start = fc.integer({ min: 0, max: 959 });
const choices = fc.array(
  fc.record({
    castle: fc.boolean(),
    pick: fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true }),
  }),
  { maxLength: 40 }
);

type Choice = { readonly castle: boolean; readonly pick: number };

function chosenMove(
  position: EnginePosition,
  castles: readonly { readonly uci: string }[],
  { castle, pick }: Choice
): number {
  const moves = engineLegalMoves(position);
  const own = new Set(castles.map(({ uci }) => uci));
  const castling = moves.filter((move) => own.has(moveUci(move)));
  const from = castle && castling.length > 0 ? castling : moves;
  return present(from[Math.floor(pick * from.length)], 'a move');
}

function agreesThroughout(seed: number, picks: readonly Choice[]): void {
  let fen = start960(seed);
  const position = new EnginePosition(fen);
  for (const choice of picks) {
    const line = present(line960(fen, []), fen);
    if (line.result !== null) return;
    expect(engineLegalMoves(position).map(moveUci).toSorted(), fen).toEqual(
      referenceMoves(fen)
    );
    const move = chosenMove(position, line.castles, choice);
    position.make(move);
    fen = present(line960(fen, [moveUci(move)]), moveUci(move)).fen;
    const reached = new EnginePosition(fen);
    expect(position.squares, fen).toEqual(reached.squares);
    expect(position.castling, fen).toBe(reached.castling);
  }
}

test('every game from any start agrees with the reference rules at every ply', () => {
  assertProperty(
    'Chess960 move generation, moving and castling rights match an independent reference',
    fc.property(start, choices, agreesThroughout)
  );
});

test.each([
  [
    'the king would cross an attacked square',
    '4kr2/8/8/8/8/8/8/4K2R w H - 0 1',
  ],
  ['the rook shielded the king', '7k/8/8/8/8/8/8/rR2K3 w B - 0 1'],
  ['a bishop stands on the way', 'k7/8/8/8/8/8/8/4KB1R w H - 0 1'],
  ['the rook cannot reach its square', 'k7/8/8/8/8/8/8/RNK5 w A - 0 1'],
  ['the king is in check', 'k3r3/8/8/8/8/8/8/4K2R w H - 0 1'],
])('no castle when %s', (_, fen) => {
  const moves = engineLegalMoves(new EnginePosition(fen)).map(moveUci);
  expect(moves.toSorted()).toEqual(referenceMoves(fen));
  expect(line960(fen, [])?.castles).toEqual([]);
});

test('the computer searches from any start and returns a legal reply', () => {
  for (const seed of [0, 3, 145, 518, 959]) {
    const fen = onlyCastlers(seed, 'O-O');
    const run = present(
      new EngineSearch(fen).best({ depth: 4, nodes: 4_000, without: 0 }),
      'a reply'
    );
    expect(referenceMoves(fen)).toContain(moveUci(run.move));
  }
});
