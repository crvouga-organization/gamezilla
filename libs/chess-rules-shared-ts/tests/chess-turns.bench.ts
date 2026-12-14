// @io-wall-ok clock
import { chessRules } from '@libs/chess-rules-shared-ts/chess-rules';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { createHarnessIds } from '@pkgs/uuid-shared-ts/seeded-create-id';
import { Chess } from 'chess.js';

function sampleLine() {
  const board = new Chess();
  const random = createHarnessIds(42).random;
  const actions: string[] = [];
  for (let ply = 0; ply < 80; ply++) {
    const moves = board.moves();
    const at = Math.floor(random() * moves.length);
    actions.push(board.move(present(moves[at], 'sample move')).lan);
  }
  return actions;
}

const line = sampleLine();
type Mode = 'session' | 'match';

function playLine(mode: Mode): number[] {
  const times: number[] = [];
  let position = chessRules.initial();
  let history = '';
  const actions: string[] = [];
  for (const action of line) {
    const start = Bun.nanoseconds();
    const next = chessRules.play(position, action, history, actions);
    times.push((Bun.nanoseconds() - start) / 1_000_000);
    if (next === null) throw new Error(`Refused ${action}`);
    position = next.position;
    if (mode === 'session') actions.push(action);
    else history = next.history;
  }
  return times;
}

function measure(mode: Mode) {
  for (let i = 0; i < 3; i++) playLine(mode);
  const times = Array.from({ length: 15 }, () => playLine(mode))
    .flat()
    .sort((a, b) => a - b);
  const ms = (percentile: number) =>
    present(times[Math.ceil(times.length * percentile) - 1], 'time').toFixed(3);
  process.stdout.write(
    `${mode}, ${times.length} plies, p50 ${ms(0.5)} ms, p95 ${ms(0.95)} ms\n`
  );
}

measure('session');
measure('match');
