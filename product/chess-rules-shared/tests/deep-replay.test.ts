import { expect, setDefaultTimeout, test } from 'bun:test';
import { chessRules } from '@product/chess-rules-shared/chess-rules';
import { present } from '@platform/assert-shared/present';
import {
  MOVE_FLAG,
  moveFlag,
  moveFrom,
  moveTo,
  moveUci,
} from '@platform/chess-companion-shared/engine-move-code';
import { engineLegalMoves } from '@platform/chess-companion-shared/engine-moves';
import {
  at,
  KING,
  KNIGHT,
  PAWN,
} from '@platform/chess-companion-shared/engine-piece';
import {
  EnginePosition,
  MAX_LINE,
} from '@platform/chess-companion-shared/engine-position';
import type { PlayedPosition } from '@platform/turn-game-shared/game-rules';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';
import { Chess } from 'chess.js';

setDefaultTimeout(30_000);

const blackStart = 'r3k2r/8/p2p4/3Pp3/8/7P/8/R3K2R b KQkq - 1 67';
const race = '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1';
function replayCheckpoint(ply: number): boolean {
  return ply % 32 === 0 || ply === MAX_LINE + 1;
}

const cases = [
  {
    start: chessRules.initial(),
    seed: 8,
    plies: 141,
    reason: 'checkmate',
    final: '2B5/3P1RQk/p7/P4P1p/n7/8/3K3p/1b6 b - - 0 71',
  },
  {
    start: blackStart,
    seed: 434,
    plies: 164,
    reason: 'repetition',
    final: '8/7K/3p4/3P3k/8/8/8/8 b - - 56 149',
  },
  {
    start: race,
    seed: 5,
    plies: 183,
    reason: 'fifty moves',
    final: '5R2/8/8/8/8/8/8/3k2K1 b - - 100 92',
  },
  {
    start: race,
    seed: 104,
    plies: 134,
    reason: 'insufficient material',
    final: '8/4k3/8/8/8/2K5/8/1n6 w - - 0 68',
  },
  {
    start: '7k/8/5KQ1/8/8/8/8/8 w - - 87 50',
    seed: 1,
    plies: 1,
    reason: 'stalemate',
    final: '7k/8/4K1Q1/8/8/8/8/8 b - - 88 50',
  },
] as const;

function visit(engine: EnginePosition, counts: Map<string, number>) {
  const replies = engineLegalMoves(engine);
  const capture = replies.find(
    (move) => moveFlag(move) === MOVE_FLAG.enPassant
  );
  const ep = capture === undefined ? -1 : moveTo(capture);
  const key = [engine.squares.join(','), engine.side, engine.castling, ep].join(
    '/'
  );
  const count = (counts.get(key) ?? 0) + 1;
  counts.set(key, count);
  return { replies, count, ep };
}

function compareTransition(
  position: string,
  move: number,
  engine: EnginePosition,
  after: string
) {
  const pawn = Math.abs(at(engine.squares, moveFrom(move))) === PAWN;
  const capture = at(engine.squares, moveTo(move)) !== 0;
  const [, , , , half, full] = position.split(' ');
  const halfmove = pawn || capture ? 0 : Number(half) + 1;
  const fullmove = Number(full) + Number(engine.side === -1);
  expect(engine.make(move)).toBe(true);
  const restored = new EnginePosition(after);
  expect(restored.squares).toEqual(engine.squares);
  expect(restored.side).toBe(engine.side);
  expect(restored.castling).toBe(engine.castling);
  expect(after.split(' ').slice(4)).toEqual([
    String(halfmove),
    String(fullmove),
  ]);
}

function witness(
  reason: string,
  engine: EnginePosition,
  count: number,
  position: string
) {
  if (reason === 'repetition') expect(count).toBe(3);
  else if (reason === 'fifty moves') expect(position.split(' ')[4]).toBe('100');
  else if (reason === 'insufficient material') {
    const pieces = [...engine.squares]
      .filter((piece) => piece !== 0)
      .sort((a, b) => a - b);
    expect(pieces).toEqual([-KING, -KNIGHT, KING]);
  } else {
    expect(engineLegalMoves(engine)).toEqual([]);
    expect(engine.inCheck()).toBe(reason === 'checkmate');
  }
}

function compareOutcome(
  played: PlayedPosition,
  engine: EnginePosition,
  count: number,
  reason: string | null
) {
  const winner = engine.side === 1 ? 'black' : 'white';
  expect(played.turn).toBe(engine.side === 1 ? 'white' : 'black');
  expect(count === 3).toBe(reason === 'repetition');
  expect(played.reason).toBe(reason);
  expect(played.winner).toBe(
    reason === null ? null : reason === 'checkmate' ? winner : 'draw'
  );
}

function compareRecords(
  frames: readonly string[],
  actions: readonly string[],
  pgn: string
) {
  const position = present(frames.at(-1), 'final position');
  const recorded = chessRules.moves(position, pgn, actions);
  expect(recorded.map((move) => move.action)).toEqual([...actions]);
  expect(recorded.map((move) => move.before)).toEqual(frames.slice(0, -1));
  expect(recorded.map((move) => move.after)).toEqual(frames.slice(1));
  if (frames[0] === chessRules.initial()) {
    expect(chessRules.moves(position, '', actions)).toEqual(recorded);
    for (const ply of [0, MAX_LINE - 1, MAX_LINE, MAX_LINE + 1, actions.length])
      if (ply <= actions.length)
        expect(chessRules.replay(actions, ply)).toBe(
          present(frames[ply], 'replay frame')
        );
  }
}

test.each(cases)(
  'generated replay to $reason from $start at seed $seed',
  ({ start, seed, plies, reason, final }) => {
    const random = createHarnessIds(seed).random;
    const archive = new Chess(start);
    const frames: string[] = [start];
    const actions: string[] = [];
    const counts = new Map<string, number>();
    let engine = new EnginePosition(start);
    let state = visit(engine, counts);
    for (let ply = 1; ply <= plies; ply++) {
      const before = present(frames.at(-1), 'last frame');
      const move = present(
        state.replies[Math.floor(random() * state.replies.length)],
        'companion reply'
      );
      const action = moveUci(move);
      expect(chessRules.legal(before).toSorted()).toEqual(
        state.replies.map(moveUci).sort()
      );
      const terminal = ply === plies;
      const checkpoint = terminal || replayCheckpoint(ply);
      const pgn = checkpoint ? archive.pgn() : '';
      const saved = checkpoint || start === chessRules.initial() ? actions : [];
      const played = present(
        chessRules.play(before, action, pgn, saved),
        before + ' ' + action
      );
      compareTransition(before, move, engine, played.position);
      archive.move(action);
      frames.push(played.position);
      actions.push(action);
      state = visit(engine, counts);
      if (engine.depth === MAX_LINE - 1)
        engine = new EnginePosition(played.position);
      expect(new EnginePosition(played.position).enPassant).toBe(state.ep);
      compareOutcome(played, engine, state.count, terminal ? reason : null);
      if (checkpoint) compareRecords(frames, actions, played.history);
    }
    expect(frames.at(-1)).toBe(final);
    witness(reason, engine, state.count, final);
    for (const reply of state.replies)
      expect(
        chessRules.play(final, moveUci(reply), archive.pgn(), [])
      ).toBeNull();
  }
);
