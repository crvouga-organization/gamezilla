import { expect, test } from 'bun:test';
import { chessRules } from '@libs/chess-rules-shared-ts/chess-rules';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { moveUci } from '@pkgs/chess-companion-shared-ts/engine-move-code';
import { engineLegalMoves } from '@pkgs/chess-companion-shared-ts/engine-moves';
import { EnginePosition } from '@pkgs/chess-companion-shared-ts/engine-position';
import { Chess } from 'chess.js';

const cycle = ['e1d1', 'g8h8', 'd1e1', 'h8g8'];
const pinned = '4r1k1/8/8/3pP3/8/8/8/4K3 w - d6 0 17';
const free = '6k1/8/8/3pP3/8/8/8/4K3 w - d6 0 17';

function replies(fen: string) {
  return engineLegalMoves(new EnginePosition(fen)).map(moveUci).sort();
}

function checkEnding(
  start: string,
  actions: readonly string[],
  continuation: string
) {
  const archived = new Chess(start);
  const prior: string[] = [];
  let position = start;
  let history = '';
  for (const action of actions) {
    const result = present(
      chessRules.play(position, action, history, prior),
      action
    );
    archived.move(action);
    prior.push(action);
    expect(result.position).toBe(archived.fen());
    const terminal = prior.length === actions.length;
    expect(result.winner, prior.join(' ')).toBe(terminal ? 'draw' : null);
    expect(result.reason).toBe(terminal ? 'repetition' : null);
    position = result.position;
    history = result.history;
  }
  expect(
    chessRules.moves(position, history, prior).map((move) => move.action)
  ).toEqual([...actions]);
  expect(replies(position)).toContain(continuation);
  expect(chessRules.play(position, continuation, history, [])).toBeNull();
  archived.move(continuation);
  expect(() => chessRules.moves(archived.fen(), archived.pgn(), [])).toThrow(
    'continues after the game ended'
  );
}

test('a pinned en passant target cannot postpone threefold repetition from a setup', () => {
  expect(replies(pinned)).not.toContain('e5d6');
  expect(replies(pinned)).toEqual(replies(pinned.replace(' d6 ', ' - ')));
  checkEnding(pinned, [...cycle, ...cycle], 'e1d1');
});

test('a double push with no legal en passant capture counts immediately in the repetition history', () => {
  const before = '4r1k1/3p4/8/4P3/8/8/8/4K3 b - - 12 16';
  expect(chessRules.play(before, 'd7d5', '', [])?.position).toBe(
    pinned.replace(' d6 ', ' - ')
  );
  checkEnding(before, ['d7d5', ...cycle, ...cycle], 'e1d1');
});

test('a legal en passant capture distinguishes the original board until the right expires', () => {
  expect(replies(free)).toContain('e5d6');
  expect(replies(free.replace(' d6 ', ' - '))).not.toContain('e5d6');
  checkEnding(free, [...cycle, ...cycle, 'e1d1'], 'g8h8');
});

test('a pinned double push in a normal game ends session, PGN and cached replay at the same ply', () => {
  const opening = 'e2e4 e7e5 d2d4 f7f5 e4f5 d8e7 d4e5 d7d5'.split(' ');
  const knights = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  const actions = [...opening, ...knights, ...knights];
  const afterPush = chessRules.replay(actions, 8);
  expect(replies(afterPush.replace(' - 0 5', ' d6 0 5'))).not.toContain('e5d6');
  const prior = actions.slice(0, -1);
  const previous = chessRules.replay(prior, prior.length);
  const last = present(
    chessRules.play(previous, 'f6g8', '', prior),
    'last knight return'
  );
  expect(last).toMatchObject({
    position: afterPush.replace(' 0 5', ' 8 9'),
    reason: 'repetition',
    winner: 'draw',
  });
  expect(chessRules.play(last.position, 'g1f3', last.history, [])).toBeNull();
  expect(() => chessRules.replay([...actions, 'g1f3'], 17)).toThrow(
    'continues after the game ended'
  );
  expect(chessRules.replay(actions, 16)).toBe(last.position);
  checkEnding(chessRules.initial(), actions, 'g1f3');
});
