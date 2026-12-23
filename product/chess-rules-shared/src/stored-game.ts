import { assert } from '@platform/assert-shared/singleton';
import {
  moveFrom,
  moveTo,
  moveUci,
  squareAt,
} from '@platform/chess-companion-shared/engine-move-code';
import {
  isCapture,
  isLegal,
  pieceMoves,
} from '@platform/chess-companion-shared/engine-moves';
import {
  KING,
  PAWN,
  QUEEN,
  ROOK,
} from '@platform/chess-companion-shared/engine-piece';
import {
  EnginePosition,
  MAX_LINE,
} from '@platform/chess-companion-shared/engine-position';
import type { RecordedMove } from '@platform/turn-game-shared/game-rules';
import { DEFAULT_POSITION, SEVEN_TAG_ROSTER } from 'chess.js';
import { checkMark, moveNotation, positionText } from './board-notation';
import { Repetitions } from './repetitions';

const STANDARD_TAGS = `${Object.entries(SEVEN_TAG_ROSTER)
  .map(([tag, value]) => `[${tag} "${value}"]`)
  .join('\n')}\n\n`;
const NOTATION =
  /^(O-O(?:-O)?|([NBRQK]?)[a-h]?[1-8]?x?([a-h][1-8])(?:=[NBRQ])?)[+#]?$/;
const PIECE_LETTERS = ' PNBRQK';
const FIFTY_MOVES_PLIES = 100;
const REBASE_DEPTH = MAX_LINE / 2;

export type StoredGame = {
  readonly moves: RecordedMove[];
  readonly repetitions: Repetitions;
};

function moveNamed(board: EnginePosition, token: string): number | undefined {
  const [, name, letter, square] = NOTATION.exec(token) ?? [];
  const target = square === undefined ? null : squareAt(square);
  const pawnOrPiece = letter ? PIECE_LETTERS.indexOf(letter) : PAWN;
  const legal = pieceMoves(board, target === null ? KING : pawnOrPiece).filter(
    (move) =>
      (target === null || moveTo(move) === target) && isLegal(board, move)
  );
  return legal.find((move) => moveNotation(board, move, legal) === name);
}

function onlyMinorPieces(board: EnginePosition): boolean {
  return !board.squares.some((piece) => {
    const kind = Math.abs(piece);
    return kind === PAWN || kind === ROOK || kind === QUEEN;
  });
}

function standardPgn(moves: readonly RecordedMove[]): string {
  const text = moves.map(({ label }, ply) =>
    ply % 2 === 0 ? `${ply / 2 + 1}. ${label}` : label
  );
  return `${STANDARD_TAGS}${text.join(' ')} *`;
}

class Replay implements StoredGame {
  readonly moves: RecordedMove[] = [];
  readonly repetitions = new Repetitions(DEFAULT_POSITION);
  position = DEFAULT_POSITION;
  private board = new EnginePosition(DEFAULT_POSITION);
  private quietPlies = 0;

  play(token: string): boolean {
    if (this.mayHaveEnded()) return false;
    const move = moveNamed(this.board, token);
    if (move === undefined) return false;
    this.advance(move, token);
    return token.replace(/[+#]$/, '') + checkMark(this.board) === token;
  }

  private mayHaveEnded(): boolean {
    return (
      this.repetitions.threefold ||
      this.quietPlies >= FIFTY_MOVES_PLIES ||
      onlyMinorPieces(this.board)
    );
  }

  private advance(move: number, label: string): void {
    const pawn = Math.abs(this.board.squares[moveFrom(move)] ?? 0) === PAWN;
    this.quietPlies =
      pawn || isCapture(this.board, move) ? 0 : this.quietPlies + 1;
    const made = this.board.make(move);
    assert.ok(made, 'a stored chess game only advances by legal moves');
    const reached = positionText(this.board);
    this.repetitions.visit(reached);
    const turn = Math.floor((this.moves.length + 1) / 2) + 1;
    const before = this.position;
    const after = `${reached} ${this.quietPlies} ${turn}`;
    this.position = after;
    this.moves.push({ action: moveUci(move), label, before, after });
    if (this.board.depth >= REBASE_DEPTH)
      this.board = new EnginePosition(after);
  }
}

export function readStoredGame(
  position: string,
  history: string
): StoredGame | null {
  if (!history.startsWith(STANDARD_TAGS)) return null;
  const replay = new Replay();
  for (const token of history.slice(STANDARD_TAGS.length).split(' ')) {
    if (token === '*' || token.endsWith('.')) continue;
    if (!replay.play(token)) return null;
  }
  return replay.position === position && standardPgn(replay.moves) === history
    ? replay
    : null;
}
