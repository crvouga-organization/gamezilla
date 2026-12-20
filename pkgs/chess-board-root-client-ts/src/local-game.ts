import { Chess, type Move, type Square } from 'chess.js';

const value = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const center = new Set(['d4', 'e4', 'd5', 'e5']);

function score(move: Move): number {
  if (move.san.endsWith('#')) return 1000;
  const capture = move.captured
    ? 10 * value[move.captured] - value[move.piece]
    : 0;
  const promotion = move.promotion ? 10 * value[move.promotion] : 0;
  const check = move.san.endsWith('+') ? 2 : 0;
  return capture + promotion + check + (center.has(move.to) ? 1 : 0);
}

function computerMove(chess: Chess): void {
  const choices = chess.moves({ verbose: true });
  const best = Math.max(...choices.map(score));
  const preferred = choices.filter((move) => score(move) === best);
  const move = preferred[chess.moveNumber() % preferred.length];
  if (move) chess.move(move);
}

export class LocalGame {
  readonly chess = new Chess();
  selected: Square | null = null;
  options: Move[] = [];
  promotion: Square | null = null;
  computer = true;

  reset(computer: boolean): void {
    this.chess.reset();
    this.computer = computer;
    this.clear();
  }

  clear(): void {
    this.selected = null;
    this.options = [];
    this.promotion = null;
  }

  choose(square: Square): void {
    if (this.chess.isGameOver() || this.promotion) return;
    if (square === this.selected) {
      this.clear();
      return;
    }
    const move = this.options.find((candidate) => candidate.to === square);
    if (move?.promotion) {
      this.promotion = square;
      return;
    }
    if (move) {
      this.commit(move);
      return;
    }
    this.clear();
    if (this.chess.get(square)?.color !== this.chess.turn()) return;
    this.selected = square;
    this.options = this.chess.moves({ square, verbose: true });
  }

  promote(piece: string): void {
    const move = this.options.find(
      (candidate) =>
        candidate.to === this.promotion && candidate.promotion === piece
    );
    if (move) this.commit(move);
  }

  undo(): Square | undefined {
    this.clear();
    if (this.computer && this.chess.turn() === 'w') this.chess.undo();
    return this.chess.undo()?.from;
  }

  status(): string {
    const turn = this.chess.turn() === 'w' ? 'White' : 'Black';
    if (this.chess.isCheckmate())
      return turn === 'White'
        ? 'Black wins by checkmate'
        : 'White wins by checkmate';
    if (this.chess.isStalemate()) return 'Draw by stalemate';
    if (this.chess.isDraw()) return 'Draw';
    if (this.promotion) return 'Choose a promotion piece';
    const check = this.chess.isCheck() ? ' · Check' : '';
    return turn + ' to move' + check;
  }

  private commit(move: Move): void {
    this.chess.move(move);
    this.clear();
    if (this.computer && !this.chess.isGameOver()) computerMove(this.chess);
  }
}
