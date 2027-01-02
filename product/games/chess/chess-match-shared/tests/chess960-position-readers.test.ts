import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import { passed } from '@product/chess-companion-shared/board-view';
import { suggestChessMove } from '@product/chess-companion-shared/companion-suggestion';
import { planFor } from '@product/chess-companion-shared/game-plan';
import { reviewPhase } from '@product/chess-companion-shared/game-review';
import { threatTo } from '@product/chess-companion-shared/threats';
import {
  chess960Initial,
  chess960Start,
} from '@product/chess-rules-shared/chess960-position';
import * as fc from 'fast-check';
import { chessActions, chessGameOver } from '../src/chess-actions';
import { playablePosition, readChessPosition } from '../src/chess-position';
import {
  chessPositionDraw,
  chessRules,
  chessSideInCheck,
} from '../src/chess-rules';

const STANDARD_LAYOUT = 518;
const PLIES_APART = 5;
const RIGHTS: Readonly<Record<string, string>> = {
  H: 'K',
  A: 'Q',
  h: 'k',
  a: 'q',
};

function asStandard(position: string): string {
  const [board = '', turn = '', rights = '', ...rest] = position.split(' ');
  const named = rights.replace(/[HAha]/g, (right) =>
    present(RIGHTS[right], 'a castling right of the standard layout')
  );
  return [board, turn, named, ...rest.slice(0, 3)].join(' ');
}

const READERS: Readonly<Record<string, (position: string) => unknown>> = {
  'readable board': (position) => readChessPosition(position)?.board(),
  'playable board': (position) => playablePosition(position)?.board(),
  'number of moves': (position) => chessActions(position).length,
  draw: chessPositionDraw,
  'side in check': chessSideInCheck,
  'game over': chessGameOver,
  'after passing': (position) => passed(position)?.board(),
  threat: threatTo,
  'plan of white': (position) => planFor(position, 'w'),
  'plan of black': (position) => planFor(position, 'b'),
  phase: reviewPhase,
};

function positionsOf(choices: readonly number[]): readonly string[] {
  let position = chess960Initial(STANDARD_LAYOUT);
  let history = '';
  const actions: string[] = [];
  const seen = [position];
  for (const choice of choices) {
    const legal = chessRules.legal(position);
    const action = legal[choice % Math.max(legal.length, 1)];
    if (action === undefined) break;
    const played = present(
      chessRules.play(position, action, history, actions),
      'a legal move'
    );
    ({ position, history } = played);
    actions.push(action);
    seen.push(position);
    if (played.winner !== null) break;
  }
  return seen;
}

const game = fc
  .array(fc.nat({ max: 5_000 }), { minLength: 20, maxLength: 50 })
  .map(positionsOf);

test('every reader finds the same in a Chess960 position of the standard layout as in standard chess', () => {
  assertProperty(
    'chess960 position readers',
    fc.property(game, (positions) => {
      for (const [ply, position] of positions.entries()) {
        if (ply % PLIES_APART !== 0) continue;
        expect(chess960Start(position)).toBe(STANDARD_LAYOUT);
        expect(chess960Start(asStandard(position))).toBeNull();
        for (const [name, read] of Object.entries(READERS))
          expect({ name, found: read(position) }).toEqual({
            name,
            found: read(asStandard(position)),
          });
      }
    }),
    { numRuns: 8 }
  );
}, 120_000);

// Chess960 spells a castle as king-to-rook (e8h8) and standard chess as
// king-to-destination (e8g8); both name the same move, so compare hints
// with castles spelled by their king destination.
function castleByDestination(
  hint: ReturnType<typeof suggestChessMove>
): ReturnType<typeof suggestChessMove> {
  if (hint === null || !hint.san.startsWith('O-O')) return hint;
  const file = hint.san.startsWith('O-O-O') ? 'c' : 'g';
  return { ...hint, uci: `${hint.from}${file}${hint.from[1]}` };
}

test('the hint is the same in both positions', () => {
  assertProperty(
    'chess960 hint',
    fc.property(game, (positions) => {
      const position = present(positions.at(-1), 'a last position');
      expect(castleByDestination(suggestChessMove(position))).toEqual(
        castleByDestination(suggestChessMove(asStandard(position)))
      );
    }),
    { numRuns: 2 }
  );
}, 120_000);

test('a castling hint names the same move in both spellings', () => {
  const position =
    '1nbqk2r/1ppp2pp/1b5n/rBp2p2/p3p1P1/N3PP2/PPPP3P/R1BQK1NR b Hh - 2 12 960:518';
  expect(suggestChessMove(position)).toMatchObject({ uci: 'e8h8', san: 'O-O' });
  expect(suggestChessMove(asStandard(position))).toMatchObject({
    uci: 'e8g8',
    san: 'O-O',
  });
  expect(castleByDestination(suggestChessMove(position))).toEqual(
    castleByDestination(suggestChessMove(asStandard(position)))
  );
}, 120_000);
