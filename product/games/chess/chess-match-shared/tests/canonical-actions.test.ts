import { expect, test } from 'bun:test';
import { chessRules } from '@product/chess-match-shared/chess-rules';

// regression: chess-play-accepts-noncanonical-actions
test('only the canonical spelling of a legal move is accepted', () => {
  const start = chessRules.initial();
  expect(chessRules.play(start, 'b2b3a', '', [])).toBeNull();
  expect(chessRules.play(start, 'b2b3q', '', [])).toBeNull();
  expect(chessRules.play(start, 'b2b3', '', [])?.label).toBe('b3');
  const promoting = '8/P6k/8/8/8/8/8/K7 w - - 0 1';
  expect(chessRules.play(promoting, 'a7a8', '', [])).toBeNull();
  expect(chessRules.play(promoting, 'a7a8q', '', [])?.label).toBe('a8=Q');
});

test('the opening move tree has the standard depth-three counts for every root move', () => {
  const expected = {
    a2a3: 380,
    a2a4: 420,
    b2b3: 420,
    b2b4: 421,
    c2c3: 420,
    c2c4: 441,
    d2d3: 539,
    d2d4: 560,
    e2e3: 599,
    e2e4: 600,
    f2f3: 380,
    f2f4: 401,
    g2g3: 420,
    g2g4: 421,
    h2h3: 380,
    h2h4: 420,
    b1a3: 400,
    b1c3: 440,
    g1f3: 440,
    g1h3: 400,
  };
  const start = chessRules.initial();
  expect(chessRules.legal(start).toSorted()).toEqual(
    Object.keys(expected).sort()
  );
  for (const [first, count] of Object.entries(expected)) {
    const reply = chessRules.play(start, first, '', []);
    if (!reply) throw new Error(first);
    const replies = chessRules.legal(reply.position);
    expect(new Set(replies).size).toBe(20);
    let leaves = 0;
    for (const second of replies) {
      const next = chessRules.play(reply.position, second, '', [first]);
      if (!next) throw new Error(first + ' ' + second);
      expect(next.turn).toBe('white');
      expect(next.winner).toBeNull();
      const legal = chessRules.legal(next.position);
      expect(new Set(legal).size).toBe(legal.length);
      leaves += legal.length;
    }
    expect({ first, leaves }).toEqual({ first, leaves: count });
  }
}, 30_000);

test('a legal move from another saved line cannot replace the supplied board', () => {
  const start = chessRules.initial();
  const e4 = chessRules.play(start, 'e2e4', '', []);
  const d4 = chessRules.play(start, 'd2d4', '', []);
  if (!e4 || !d4) throw new Error('missing legal opening');
  for (const position of [
    start,
    d4.position,
    e4.position.replace(' 0 1', ' 99 1'),
  ]) {
    expect(chessRules.play(position, 'e7e5', e4.history, [])).toBeNull();
    expect(chessRules.play(position, 'e7e5', '', ['e2e4'])).toBeNull();
  }
  expect(chessRules.play(e4.position, 'e7e5', e4.history, ['d2d4'])).toBeNull();
  expect(
    chessRules.play(e4.position, 'e7e5', e4.history, ['e2e4'])?.label
  ).toBe('e5');
});

test('invalid saved moves cannot enter replay or displace a valid continuation', () => {
  const start = chessRules.initial();
  const e4 = chessRules.play(start, 'e2e4', '', []);
  if (!e4) throw new Error('missing e4');
  for (const action of ['e2e4a', 'e2e4q', 'e2e4queen', 'e2e5']) {
    expect(chessRules.play(e4.position, 'e7e5', '', [action])).toBeNull();
    expect(() => chessRules.replay([action], 1)).toThrow();
  }
  expect(chessRules.play(e4.position, 'e7e5', '1. e9 *', [])).toBeNull();
  expect(chessRules.play(e4.position, 'e7e5', '', ['e2e4'])?.label).toBe('e5');
});

test('the replay boundary stops at the automatic repetition draw', () => {
  const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  const repeated = [...cycle, ...cycle];
  const actions = [...repeated, 'e2e4'];
  expect(chessRules.replay(actions, 8)).toBe(
    chessRules.initial().replace(' 0 1', ' 8 5')
  );
  expect(() => chessRules.replay(actions, 9)).toThrow();
});

test('a resumed PGN that ran past a draw cannot seed future replays', () => {
  const pgn = '1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 5. e4 *';
  const e4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 5';
  expect(chessRules.play(e4, 'e7e5', pgn, [])).toBeNull();
  const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  expect(() =>
    chessRules.replay([...cycle, ...cycle, 'e2e4', 'e7e5'], 10)
  ).toThrow();
});

test('matching saved moves are validated even for annotated games', () => {
  const pgn = '1. e4 {comment} e5 *';
  const moves = ['e2e4', 'e7e5'];
  const position = chessRules.replay(moves, 2);
  expect(chessRules.play(position, 'g1f3', pgn, moves)?.label).toBe('Nf3');
  expect(chessRules.play(position, 'g1f3', pgn, ['e2e4'])).toBeNull();
});
