import { assert } from '@platform/assert-shared/singleton';
import type {
  PlayedPosition,
  RecordedMove,
} from '@platform/turn-game-shared/game-rules';
import {
  moveFrom,
  moveTo,
  moveUci,
  squareAt,
} from '@product/chess-companion-shared/engine-move-code';
import {
  hasLegalMove,
  isCapture,
  isLegal,
  pieceMoves,
} from '@product/chess-companion-shared/engine-moves';
import {
  BISHOP,
  KING,
  PAWN,
} from '@product/chess-companion-shared/engine-piece';
import {
  EnginePosition,
  MAX_LINE,
} from '@product/chess-companion-shared/engine-position';
import { checkMark, moveNotation, positionText } from './board-notation';
import { Repetitions } from './repetitions';

const NOTATION =
  /^(O-O(?:-O)?|([NBRQK]?)[a-h]?[1-8]?x?([a-h][1-8])(?:=[NBRQ])?)[+#]?$/;
const PIECE_LETTERS = ' PNBRQK';
const FIFTY_MOVES_PLIES = 100;
const REBASE_DEPTH = MAX_LINE / 2;

/** Neither side can ever mate: a lone minor piece, or only bishops on one colour of square. */
function insufficientMaterial(board: EnginePosition): boolean {
  let minors = 0;
  let bishops = 0;
  let light = 0;
  for (const [square, piece] of board.squares.entries()) {
    const kind = Math.abs(piece);
    if (kind === 0 || kind === KING) continue;
    if (kind === PAWN || kind > BISHOP) return false;
    minors += 1;
    if (kind !== BISHOP) continue;
    bishops += 1;
    light += ((square >> 4) + square) & 1;
  }
  return minors <= 1 || (bishops === minors && light % bishops === 0);
}

/** A game played over on the computer's own board, by stored notation or by action. */
export class EngineReplay {
  readonly moves: RecordedMove[] = [];
  readonly repetitions: Repetitions;
  position: string;
  private board: EnginePosition;
  private quietPlies: number;
  private turn: number;
  private readonly start: string;

  constructor(position: string) {
    assert.nonEmptyString(position, 'a replay starts from a chess position');
    const [, , , , quiet, turn, start] = position.split(' ');
    this.position = position;
    this.board = new EnginePosition(position);
    this.repetitions = new Repetitions(position);
    this.quietPlies = Number(quiet);
    this.turn = Number(turn);
    this.start = start === undefined ? '' : ` ${start}`;
  }

  get side(): 'white' | 'black' {
    return this.board.side === 1 ? 'white' : 'black';
  }

  /** Plays a move by the exact notation a game is stored with. */
  read(token: string): boolean {
    if (this.drawn() !== null) return false;
    const [, name, letter, square] = NOTATION.exec(token) ?? [];
    const target = square === undefined ? null : squareAt(square);
    const pawnOrPiece = letter ? PIECE_LETTERS.indexOf(letter) : PAWN;
    const legal = this.legal(target === null ? KING : pawnOrPiece).filter(
      (move) => target === null || moveTo(move) === target
    );
    const move = legal.find(
      (candidate) => moveNotation(this.board, candidate, legal) === name
    );
    return move !== undefined && this.advance(move, legal).label === token;
  }

  /** Plays every move of a stored move text, skipping its move numbers and closing `*`. */
  readAll(text: string): boolean {
    return text
      .split(' ')
      .every(
        (token) => token === '*' || token.endsWith('.') || this.read(token)
      );
  }

  /** Plays a move by its action, or refuses it and leaves the game as it was. */
  play(action: string): boolean {
    if (this.drawn() !== null) return false;
    const piece = this.board.squares[squareAt(action)] ?? 0;
    if (piece * this.board.side <= 0) return false;
    const legal = this.legal(Math.abs(piece));
    const move = legal.find((candidate) => moveUci(candidate) === action);
    if (move === undefined) return false;
    this.advance(move, legal);
    return true;
  }

  result(): Pick<PlayedPosition, 'winner' | 'reason'> {
    if (!hasLegalMove(this.board)) {
      if (!this.board.inCheck()) return { winner: 'draw', reason: 'stalemate' };
      return {
        winner: this.board.side === 1 ? 'black' : 'white',
        reason: 'checkmate',
      };
    }
    const reason = this.drawn();
    return { winner: reason === null ? null : 'draw', reason };
  }

  private drawn(): string | null {
    if (insufficientMaterial(this.board)) return 'insufficient material';
    if (this.repetitions.threefold) return 'repetition';
    return this.quietPlies >= FIFTY_MOVES_PLIES ? 'fifty moves' : null;
  }

  private legal(piece: number): number[] {
    return pieceMoves(this.board, piece).filter((move) =>
      isLegal(this.board, move)
    );
  }

  private advance(move: number, legal: readonly number[]): RecordedMove {
    const { board } = this;
    const name = moveNotation(board, move, legal);
    const pawn = Math.abs(board.squares[moveFrom(move)] ?? 0) === PAWN;
    this.quietPlies = pawn || isCapture(board, move) ? 0 : this.quietPlies + 1;
    if (board.side === -1) this.turn += 1;
    const made = board.make(move);
    assert.ok(made, 'a chess game only advances by legal moves');
    const reached = positionText(board);
    this.repetitions.visit(reached);
    const played = {
      action: moveUci(move),
      label: name + checkMark(board),
      before: this.position,
      after: `${reached} ${this.quietPlies} ${this.turn}${this.start}`,
    };
    this.position = played.after;
    this.moves.push(played);
    if (board.depth >= REBASE_DEPTH)
      this.board = new EnginePosition(played.after);
    return played;
  }
}
