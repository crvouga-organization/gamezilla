// @io-wall-ok clock

import { present } from '@platform/assert-shared/present';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';
import { chessRules } from '@product/chess-match-shared/chess-rules';
import { chess960Initial } from '@product/chess-rules-shared/chess960-position';

const CHESS960 = chess960Initial(145);

function sampleLine(start: string) {
  const random = createHarnessIds(42).random;
  const actions: string[] = [];
  let position = start;
  for (let ply = 0; ply < 80; ply++) {
    const legal = chessRules.legal(position);
    const action = present(
      legal[Math.floor(random() * legal.length)],
      'sample move'
    );
    const next = present(
      chessRules.play(position, action, '', actions),
      action
    );
    if (next.winner !== null) break;
    actions.push(action);
    position = next.position;
  }
  return actions;
}

type Mode = 'session' | 'match' | 'Chess960 session' | 'Chess960 cold';

const lines = {
  standard: sampleLine(chessRules.initial()),
  chess960: sampleLine(CHESS960),
};

function forget() {
  chessRules.play(CHESS960, present(lines.chess960[0], 'a move'), '', []);
}

function playLine(mode: Mode): number[] {
  const times: number[] = [];
  const chess960 = mode.startsWith('Chess960');
  const line = chess960 ? lines.chess960 : lines.standard;
  let position = chess960 ? CHESS960 : chessRules.initial();
  let history = '';
  const actions: string[] = [];
  for (const action of line) {
    if (mode === 'Chess960 cold') forget();
    const start = Bun.nanoseconds();
    const next = chessRules.play(position, action, history, actions);
    times.push((Bun.nanoseconds() - start) / 1_000_000);
    if (next === null) throw new Error(`Refused ${action}`);
    position = next.position;
    if (mode !== 'match') actions.push(action);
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
measure('Chess960 session');
measure('Chess960 cold');
