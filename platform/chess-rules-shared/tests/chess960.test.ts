import { expect, test } from 'bun:test';
import { line960, start960 } from '@platform/chess-rules-shared/chess960';
import { readNotation, writePgn } from '@platform/chess-rules-shared/notation';

test('all Scharnagl starts use opposite bishops and bracket the king with rooks', () => {
  const seen = new Set<string>();
  for (let seed = 0; seed < 960; seed++) {
    const position = start960(seed);
    const rank = position.split('/')[0] ?? '';
    seen.add(rank);
    expect(rank).toMatch(/r.*k.*r/);
    expect((rank.lastIndexOf('b') - rank.indexOf('b')) % 2).toBe(1);
    expect(line960(position, [])?.result).toBeNull();
  }
  expect(seen.size).toBe(960);
  expect(start960(518)).toContain('RNBQKBNR w HAha');
  expect(() => start960(960)).toThrow();
});

test.each([
  ['6KR', 'H', 'g1h1'],
  ['4KR2', 'F', 'e1f1'],
  ['5KR1', 'G', 'f1g1'],
  ['1K5R', 'H', 'b1h1'],
])(
  'short castling handles stationary and crossing pieces on %s',
  (rank, right, action) => {
    const position = 'k7/8/8/8/8/8/8/' + rank + ' w ' + right + ' - 0 1';
    const line = { position, actions: [action], variant: 'Chess960' as const };
    expect(line960(position, [action])?.fen).toBe(
      'k7/8/8/8/8/8/8/5RK1 b - - 1 1'
    );
    expect(readNotation(writePgn(line), 5)).toEqual(line);
  }
);

test('castling checks the transit path, final exposure and lost rights', () => {
  for (const position of [
    '4kr2/8/8/8/8/8/8/4K2R w H - 0 1',
    '7k/8/8/8/8/8/8/rR2K3 w B - 0 1',
    'k7/8/8/8/8/8/8/4KB1R w H - 0 1',
  ])
    expect(line960(position, [])?.castles).toEqual([]);
  const position = 'k7/8/8/8/8/8/8/4K2R w H - 0 1';
  expect(line960(position, ['h1h2', 'a8b8', 'h2h1', 'b8a8'])?.castles).toEqual(
    []
  );
  expect(line960(position, ['e1h1', 'a8b8', 'g1f1'])).toBeNull();
  expect(line960(position.replace(' H ', ' B '), [])).toBeNull();
});

test('black can castle long and resume a PGN from a later move number', () => {
  const position = '2rk4/8/8/8/8/8/8/7K b c - 9 23';
  const line = {
    position,
    variant: 'Chess960' as const,
    actions: ['d8c8', 'h1h2'],
  };
  expect(line960(position, line.actions)?.fen).toBe(
    '2kr4/8/8/8/8/8/7K/8 b - - 11 24'
  );
  expect(writePgn(line)).toContain('23... O-O-O 24. Kh2');
  expect(readNotation(writePgn(line), 5)).toEqual(line);
  expect(readNotation(writePgn(line), 1)).toBeNull();
});

test('opening swaps work for both colors and replay with ordinary moves', () => {
  const line = {
    position: start960(3),
    variant: 'Chess960' as const,
    actions: ['f1g1', 'f8g8', 'e2e4'],
  };
  const pgn = writePgn(line);
  expect(pgn).toContain('1. O-O O-O 2. e4');
  expect(readNotation(pgn, 3)).toEqual(line);
  expect(readNotation(line.position, 3)).toEqual({ ...line, actions: [] });
  expect(readNotation(pgn.replace('e4', 'Ke6'), 3)).toBeNull();
  expect(line960(line.position, line.actions)?.fen).toEndWith(' b - - 0 2');
});

test('rook capture revokes the original right and castling cannot leave check', () => {
  const position = 'k6r/8/8/8/8/8/8/4K2R b H - 0 1';
  expect(line960(position, ['h8h1'])?.fen).toEndWith(' w - - 0 2');
  expect(line960('k3r3/8/8/8/8/8/8/4K2R w H - 0 1', [])?.castles).toEqual([]);
});
