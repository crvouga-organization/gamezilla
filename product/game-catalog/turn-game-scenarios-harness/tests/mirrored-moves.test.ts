import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { TURN_GAMES } from '@product/game-scenarios-harness/targets';
import { CHESS_REFEREE } from '../src/chess-referee';
import { CONNECT_FOUR_REFEREE } from '../src/connect-four-referee';
import { TWO_SIDED_QUORIDOR_REFEREE } from '../src/quoridor-referee';

const mirrors = {
  chess: CHESS_REFEREE.mirror,
  'connect-four': CONNECT_FOUR_REFEREE.mirror,
  quoridor: TWO_SIDED_QUORIDOR_REFEREE.mirror,
};

type Move = {
  readonly from: string;
  readonly action: string;
  readonly to: string;
  readonly turn: 'white' | 'black';
  readonly winner: 'white' | 'black' | 'draw' | null;
};

function reflected(
  id: keyof typeof mirrors,
  reason: string | null,
  left: Move,
  right: Move
) {
  const mirror = present(mirrors[id], 'a reflection for this game');
  const { rules } = present(
    TURN_GAMES.find((game) => game.shared.id === id),
    id
  ).shared.turnGame;
  for (const [move, other] of [
    [left, right],
    [right, left],
  ] as const) {
    expect(mirror.position(move.from)).toBe(other.from);
    expect(mirror.action(move.action, move.from)).toBe(other.action);
    const result = present(
      rules.play(move.from, move.action, '', []),
      'both moves are legal'
    );
    expect(result.position).toBe(move.to);
    expect(result.turn).toBe(move.turn);
    expect(result.winner).toBe(move.winner);
    expect(result.reason).toBe(reason);
    if (result.winner !== null && typeof result.winner === 'string')
      expect(mirror.winner?.(result.winner) ?? result.winner).toBe(
        present(other.winner, 'a reflected result')
      );
    const compare = mirror.comparable ?? ((position: string) => position);
    expect(compare(mirror.position(result.position))).toBe(compare(other.to));
  }
}

test('chess reverses ranks, turn and winner for a rook mate', () => {
  reflected(
    'chess',
    'checkmate',
    {
      from: '7k/8/6K1/R7/8/8/8/8 w - - 1 2',
      action: 'a5a8',
      to: 'R6k/8/6K1/8/8/8/8/8 b - - 2 2',
      turn: 'black',
      winner: 'white',
    },
    {
      from: '8/8/8/8/r7/6k1/8/7K b - - 1 2',
      action: 'a4a1',
      to: '8/8/8/8/8/6k1/8/r6K w - - 2 3',
      turn: 'white',
      winner: 'black',
    }
  );
});

test('chess reflects castling rights and counts a quiet move for either colour', () => {
  reflected(
    'chess',
    null,
    {
      from: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 7 8',
      action: 'e1g1',
      to: 'r3k2r/8/8/8/8/8/8/R4RK1 b kq - 8 8',
      turn: 'black',
      winner: null,
    },
    {
      from: 'r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 7 8',
      action: 'e8g8',
      to: 'r4rk1/8/8/8/8/8/8/R3K2R w KQ - 8 9',
      turn: 'white',
      winner: null,
    }
  );
});

test('Connect Four keeps the winner when the fourth disc lands at the opposite edge', () => {
  reflected(
    'connect-four',
    'four in a row',
    {
      from: 'c4:1:010101',
      action: '0',
      to: 'c4:1:0101010',
      turn: 'black',
      winner: 'white',
    },
    {
      from: 'c4:1:656565',
      action: '6',
      to: 'c4:1:6565656',
      turn: 'black',
      winner: 'white',
    }
  );
});

test('Quoridor reflects the wall slot and the pawn on different grids', () => {
  reflected(
    'quoridor',
    null,
    {
      from: 'quoridor:1:classic:d1',
      action: 'a2v',
      to: 'quoridor:1:classic:d1,a2v',
      turn: 'white',
      winner: null,
    },
    {
      from: 'quoridor:1:classic:f1',
      action: 'h2v',
      to: 'quoridor:1:classic:f1,h2v',
      turn: 'white',
      winner: null,
    }
  );
});

test('Quoridor keeps the winner when the pawn arrives on the opposite file', () => {
  const left =
    'quoridor:1:classic:d1,e8,d2,e7,d3,e6,d4,e5,d5,e4,d6,e3,d7,e2,d8,f2';
  const right =
    'quoridor:1:classic:f1,e8,f2,e7,f3,e6,f4,e5,f5,e4,f6,e3,f7,e2,f8,d2';
  reflected(
    'quoridor',
    'opposite row reached',
    {
      from: left,
      action: 'd9',
      to: `${left},d9`,
      turn: 'black',
      winner: 'white',
    },
    {
      from: right,
      action: 'f9',
      to: `${right},f9`,
      turn: 'black',
      winner: 'white',
    }
  );
});

test('chess keeps a fifty-move draw when the colours trade places', () => {
  reflected(
    'chess',
    'fifty moves',
    {
      from: '8/8/8/4k3/8/8/3RK3/8 w - - 99 80',
      action: 'd2c2',
      to: '8/8/8/4k3/8/8/2R1K3/8 b - - 100 80',
      turn: 'black',
      winner: 'draw',
    },
    {
      from: '8/3rk3/8/8/4K3/8/8/8 b - - 99 80',
      action: 'd7c7',
      to: '8/2r1k3/8/8/4K3/8/8/8 w - - 100 81',
      turn: 'white',
      winner: 'draw',
    }
  );
});
