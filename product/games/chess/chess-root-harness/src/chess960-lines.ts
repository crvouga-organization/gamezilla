import { present } from '@platform/assert-shared/present';
import type { GameRules } from '@platform/turn-game-shared/game-rules';
import { chessGameShared } from '@product/chess-game-shared/chess-game';

const PLAYOUTS = 2_000;
const LONGEST = 24;

type Line = {
  readonly moves: readonly string[];
  readonly position: string;
  readonly history: string;
};

const rules: GameRules = chessGameShared.turnGame.rules;

/** A row of a position with every empty square written as a dot. */
export function backRow(position: string, side: 'white' | 'black'): string {
  const rows = (position.split(' ')[0] ?? '').split('/');
  return (rows[side === 'white' ? 7 : 0] ?? '').replace(/\d/g, (empty) =>
    '.'.repeat(Number(empty))
  );
}

function manOn(position: string, square: string): string | undefined {
  return square[1] === '1'
    ? backRow(position, 'white')[square.charCodeAt(0) - 97]
    : undefined;
}

/** White's castle now, written as the king's square and then its own rook's. */
export function whiteCastle(position: string): string | null {
  if (position.split(' ')[1] !== 'w') return null;
  const castle = rules
    .legal(position)
    .find(
      (action) =>
        manOn(position, action.slice(0, 2)) === 'K' &&
        manOn(position, action.slice(2, 4)) === 'R'
    );
  return castle ?? null;
}

function next(line: Line, action: string): Line | null {
  const played = rules.play(line.position, action, line.history, line.moves);
  return played === null || played.winner !== null
    ? null
    : {
        moves: [...line.moves, action],
        position: played.position,
        history: played.history,
      };
}

/** The same choices every run, so a failing scenario fails again. */
function repeatableChoice(seed: number) {
  let state = seed;
  return <T>(choices: readonly T[]): T | undefined => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return choices[(state >>> 16) % choices.length];
  };
}

function reachCastle(start: string, seed: number, least: number): Line | null {
  const choose = repeatableChoice(seed);
  let line: Line = { moves: [], position: start, history: '' };
  while (line.moves.length < LONGEST) {
    if (line.moves.length >= least && whiteCastle(line.position) !== null)
      return line;
    const action = choose(rules.legal(line.position));
    const played = action === undefined ? null : next(line, action);
    if (played === null) return null;
    line = played;
  }
  return null;
}

/** White's king steps aside and back while the squares it would castle over stay as they were. */
function stepAside(line: Line): Line | null {
  const castle = present(whiteCastle(line.position), 'a castle to give up');
  const home = castle.slice(0, 2);
  for (const step of rules.legal(line.position)) {
    if (!step.startsWith(home) || step.slice(0, 4) === castle) continue;
    let away = next(line, step);
    const back = step.slice(2, 4) + home;
    for (const action of [null, back, null]) {
      if (away === null) break;
      const reply = action ?? rules.legal(away.position)[0];
      away = reply === undefined ? null : next(away, reply);
    }
    if (
      away !== null &&
      backRow(away.position, 'white') === backRow(line.position, 'white')
    )
      return away;
  }
  return null;
}

export type CastlingLine = {
  readonly moves: readonly string[];
  readonly castle: string;
};

/** Legal moves from `start` until White can castle, or until its king has moved and come back. */
export function castlingLine(start: string, kingMoved = false): CastlingLine {
  for (let seed = 1; seed <= PLAYOUTS; seed += 1) {
    const ready = reachCastle(start, seed, kingMoved ? seed % LONGEST : 0);
    if (ready === null) continue;
    const castle = present(whiteCastle(ready.position), 'a castle for White');
    const line = kingMoved ? stepAside(ready) : ready;
    if (line === null || next(ready, castle) === null) continue;
    return { moves: line.moves, castle };
  }
  throw new Error(`No castling line was found from ${start}`);
}
