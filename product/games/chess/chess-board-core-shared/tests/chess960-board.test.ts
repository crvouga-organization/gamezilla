import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  chess960Action,
  playedSquares,
} from '@product/chess-board-core-shared/chess960-setup';
import { ChessGame } from '@product/chess-board-core-shared/game';
import { isSquare } from '@product/chess-board-core-shared/geometry';
import { createPieceRowsTracker } from '@product/chess-board-core-shared/piece-rows';
import { probeForBoardPosition } from '@product/chess-board-core-shared/probe';
import { speakMove } from '@product/chess-board-core-shared/speak-move';
import type { Square } from '@product/chess-board-core-shared/types';
import { line960 } from '@product/chess-rules-shared/chess960';
import {
  chess960Fen,
  chess960Initial,
  withStart,
} from '@product/chess-rules-shared/chess960-position';
import fc from 'fast-check';

function square(name: string): Square {
  if (!isSquare(name)) throw new Error(`${name} is not a square`);
  return name;
}

/** The start with only the kings and the rooks of one wing, a move into the game. */
function clearedStart(seed: number, wing: 'g' | 'c'): string {
  const [placement = '', , rights = ''] = chess960Initial(seed).split(' ');
  const right = rights.charAt(wing === 'g' ? 2 : 3);
  const back = [...placement.slice(0, 8)]
    .map((piece, file) =>
      piece === 'k' || 'abcdefgh'.charAt(file) === right ? piece : '1'
    )
    .join('')
    .replace(/1+/g, (cleared) => String(cleared.length));
  return `${back}/pppppppp/8/8/8/8/PPPPPPPP/${back.toUpperCase()} w ${right.toUpperCase()}${right} - 0 9 960:${seed}`;
}

/** Every way the 960 starts can put a king and the rook of one wing, once each. */
function castlingLayouts(
  wing: 'g' | 'c'
): readonly [seed: number, start: string][] {
  const layouts = new Map<string, [seed: number, start: string]>();
  for (let seed = 0; seed < 960; seed++) {
    const start = clearedStart(seed, wing);
    const layout = chess960Fen(start);
    if (!layouts.has(layout)) layouts.set(layout, [seed, start]);
  }
  return [...layouts.values()];
}

test.each(['g', 'c'] as const)(
  'from every start the king castles by going onto its rook, ending on the %s file',
  (wing) => {
    for (const [seed, start] of castlingLayouts(wing)) {
      const castle = present(
        line960(chess960Fen(start), [])?.castles[0],
        start
      );
      const king = square(castle.uci.slice(0, 2));
      const rook = square(castle.uci.slice(2, 4));
      const mine = new ChessGame(start);
      const theirs = new ChessGame(start);
      const rows = createPieceRowsTracker();
      const before = rows.next(mine.getSnapshot().position, null);
      const idOf = (at: Square, pieces: typeof before) =>
        pieces.find((piece) => piece.square === at)?.id;
      const [kingId, rookId] = [idOf(king, before), idOf(rook, before)];

      expect(mine.legalMovesFrom(king), start).toContain(rook);
      const played = mine.tryMove({ from: king, to: rook });
      if (!played.ok) throw new Error(`${castle.uci} refused in ${start}`);
      expect(played.move).toMatchObject({
        from: king,
        to: `${wing}1`,
        castle: { rookFrom: rook, rookTo: wing === 'g' ? 'f1' : 'd1' },
      });
      expect(chess960Action(start, played.move)).toBe(castle.uci);
      const after = present(line960(chess960Fen(start), [castle.uci]), start);
      const { fen, position, lastMove } = mine.getSnapshot();
      expect(fen).toBe(withStart(after.fen, seed));

      const arrived = theirs.applyExternalFen(fen);
      expect(arrived?.moved, start).toMatchObject({
        castle: played.move.castle,
      });
      const moved = rows.next(position, lastMove);
      expect(idOf(square(`${wing}1`), moved), start).toBe(
        present(kingId, king)
      );
      expect(idOf(square(wing === 'g' ? 'f1' : 'd1'), moved), start).toBe(
        present(rookId, rook)
      );
    }
  }
);

test('the board plays any Chess960 game the reference rules allow, and no other move', () => {
  assertProperty(
    'the Chess960 board and the reference rules reach the same positions',
    fc.property(
      fc.integer({ min: 0, max: 959 }),
      fc.array(fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true }), {
        maxLength: 30,
      }),
      (seed, picks) => {
        const game = new ChessGame(chess960Initial(seed));
        const watcher = new ChessGame(chess960Initial(seed));
        for (const pick of picks) {
          const { fen, position, turn, isGameOver } = game.getSnapshot();
          if (isGameOver) return;
          const squares = position.flatMap((piece, index) =>
            piece?.color === turn
              ? [square(`${'abcdefgh'.charAt(index % 8)}${(index >> 3) + 1}`)]
              : []
          );
          const moves = squares.flatMap((from) =>
            game.legalMovesFrom(from).map((to) => ({ from, to }))
          );
          const move = present(moves[Math.floor(pick * moves.length)], fen);
          const promotion = game.moveRequiresPromotion(move.from, move.to);
          const played = game.tryMove({
            ...move,
            ...(promotion ? { promotion: 'q' as const } : {}),
          });
          if (!played.ok) throw new Error(`${JSON.stringify(move)} in ${fen}`);
          const action =
            chess960Action(fen, played.move) ??
            move.from + move.to + (promotion ? 'q' : '');
          const line = present(line960(chess960Fen(fen), [action]), action);
          const next = game.getSnapshot().fen;
          expect(next).toBe(withStart(line.fen, seed));
          expect(watcher.applyExternalFen(next)?.moved).not.toBeNull();
          expect(watcher.getSnapshot().fen).toBe(next);
        }
      }
    )
  );
});

test('a king also castles by going to where castling ends, unless that is one step away', () => {
  const start = clearedStart(518, 'g');
  const standard = new ChessGame(start);
  expect(standard.legalMovesFrom('e1').toSorted()).toEqual([
    'd1',
    'f1',
    'g1',
    'h1',
  ]);
  expect(standard.tryMove({ from: 'e1', to: 'g1' })).toMatchObject({
    ok: true,
    move: { castle: { rookFrom: 'h1' } },
  });
  const [, beside] = present(
    castlingLayouts('g').find(([, layout]) => layout.includes('/5K1R w ')),
    'a start with its king on f1'
  );
  const step = new ChessGame(beside);
  expect(step.tryMove({ from: 'f1', to: 'g1' })).toMatchObject({
    ok: true,
    move: { from: 'f1', to: 'g1' },
  });
  expect(step.getSnapshot().position[5]).toBeNull();
});

test('a waiting player can line castling up before the other side has moved', () => {
  const start = clearedStart(518, 'g').replace(' w ', ' b ');
  const game = new ChessGame(start);
  expect(game.premoveTargetsFrom('e1')).toContain('h1');
  expect(game.premoveTargetsFrom('e1')).toContain('g1');
  const lost = new ChessGame(start.replace(' Hh ', ' h '));
  expect(lost.premoveTargetsFrom('e1')).not.toContain('h1');
});

test('a castle marks where the king ended and is spoken by its side', () => {
  const start = clearedStart(518, 'g');
  const game = new ChessGame(start);
  const played = game.tryMove({ from: 'e1', to: 'h1' });
  if (!played.ok) throw new Error('castling was refused');
  const { fen } = game.getSnapshot();
  expect(playedSquares(fen, 'e1', 'h1')).toEqual({ from: 'e1', to: 'g1' });
  expect(playedSquares(fen, 'e2', 'e4')).toEqual({ from: 'e2', to: 'e4' });
  const spoken = { inCheck: false, isCheckmate: false, isStalemate: false };
  expect(
    speakMove({ move: played.move, piece: null, isGameOver: false, ...spoken })
  ).toBe('King castles kingside');
  const long: Square = 'c1';
  expect(
    speakMove({
      move: {
        from: 'b1',
        to: long,
        castle: { rookFrom: 'a1', rookTo: 'd1' },
      },
      piece: null,
      isGameOver: false,
      ...spoken,
    })
  ).toBe('King castles queenside');
});

test('the board probe reads a Chess960 position whole', () => {
  const fen = chess960Initial(0);
  const probe = probeForBoardPosition({ fen, size: 320, orientation: 'white' })(
    {
      interactive: true,
      selected: null,
      legalTargets: [],
      lastMove: null,
      promotion: null,
      premoves: [],
      cursor: 'a1',
    }
  );
  expect(probe.fen).toBe(fen);
  expect(probe.pieces).toHaveLength(32);
  expect(probe.status).toBe('playing');
});

test('a malformed Chess960 position is not shown', () => {
  const game = new ChessGame(chess960Initial(0));
  const { fen } = game.getSnapshot();
  expect(game.applyExternalFen(fen.replace('960:0', '960:1'))).toBeNull();
  expect(game.getSnapshot().fen).toBe(fen);
});
