import { expect, setDefaultTimeout, test } from 'bun:test';
import { chessRules } from '@libs/chess-rules-shared-ts/chess-rules';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { moveUci } from '@pkgs/chess-companion-shared-ts/engine-move-code';
import { engineLegalMoves } from '@pkgs/chess-companion-shared-ts/engine-moves';
import { EnginePosition } from '@pkgs/chess-companion-shared-ts/engine-position';
import { createHarnessIds } from '@pkgs/uuid-shared-ts/seeded-create-id';
import { Chess } from 'chess.js';

setDefaultTimeout(30_000);

function compare(position: string, engine: EnginePosition, drawn = false) {
  const moves = engineLegalMoves(engine);
  const replies = moves.map(moveUci).sort();
  if (drawn) {
    const board = new Chess(position);
    expect(
      board
        .moves({ verbose: true })
        .map((move) => move.lan)
        .sort()
    ).toEqual(replies);
    expect(chessRules.legal(position)).toEqual([]);
    for (const reply of replies)
      expect(chessRules.play(position, reply, '', [])).toBeNull();
  } else
    expect(chessRules.legal(position).toSorted(), position).toEqual(replies);
  const restored = new EnginePosition(position);
  expect(engine.squares).toEqual(restored.squares);
  expect(engine.side).toBe(restored.side);
  expect(engine.castling).toBe(restored.castling);
  return moves;
}

test.each([1, 13, 37, 65, 99, 402, 1009, 7079])(
  'independent move generation and undo agree with a saved match at seed %i',
  (seed) => {
    const random = createHarnessIds(seed).random;
    let position = chessRules.initial();
    const engine = new EnginePosition(position);
    const frames = [position];
    let pgn = '';
    const actions: string[] = [];
    for (let ply = 0; ply < 64; ply++) {
      const moves = compare(position, engine);
      const move = present(
        moves[Math.floor(random() * moves.length)],
        'missing move at ' + position
      );
      const action = moveUci(move);
      const session = present(
        chessRules.play(position, action, '', actions),
        'session ' + position + ' ' + action
      );
      const match = chessRules.play(position, action, pgn, []);
      expect(match).toEqual(session);
      expect(engine.make(move)).toBe(true);
      actions.push(action);
      position = session.position;
      frames.push(position);
      pgn = session.history;
      if (session.winner !== null) break;
    }
    compare(position, engine);
    expect(chessRules.replay(actions, actions.length)).toBe(position);
    for (let ply = actions.length; ply > 0; ply--) {
      expect(engine.depth).toBe(ply);
      engine.unmake();
      const previous = present(frames[engine.depth], 'missing replay frame');
      compare(previous, engine);
    }
  }
);

test.each([
  'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
  '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 17',
  '4r1k1/8/8/3pP3/8/8/8/4K3 w - d6 0 17',
  '1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1',
  '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
])(
  'the two engines agree on every legal reply after a special move in %s',
  (position) => {
    const engine = new EnginePosition(position);
    for (const move of compare(position, engine)) {
      const action = moveUci(move);
      const result = present(chessRules.play(position, action, '', []), action);
      expect(engine.make(move)).toBe(true);
      const drawn = action === 'a7b8b' || action === 'a7b8n';
      if (drawn)
        expect(result).toMatchObject({
          winner: 'draw',
          reason: 'insufficient material',
        });
      compare(result.position, engine, drawn);
      engine.unmake();
      compare(position, engine);
    }
  }
);
