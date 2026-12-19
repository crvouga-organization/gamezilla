import { Chess } from 'chess.js';
import { parseFen } from './fen';
import { playUci } from './moves';

export type ChessLine = {
  readonly position: string;
  readonly actions: readonly string[];
};
export const NOTATION_LIMIT = 32768;

export function readNotation(
  input: string,
  maxPlies: number
): ChessLine | null {
  const text = input.trim();
  if (!text || text.length > NOTATION_LIMIT) return null;
  try {
    if (parseFen(text).ok)
      return {
        position: new Chess(text.replace(/\s+/g, ' ')).fen(),
        actions: [],
      };
    return readGame(text, maxPlies);
  } catch {
    return null;
  }
}

function readGame(text: string, maxPlies: number): ChessLine | null {
  const board = new Chess();
  board.loadPgn(text, { strict: true });
  const headers = board.getHeaders();
  if (headers['Variant'] && headers['Variant'] !== 'Standard') return null;
  const moves = board.history({ verbose: true });
  if (moves.length > maxPlies) return null;
  const position = moves[0]?.before ?? board.fen();
  if (!moves.length && !headers['FEN']) return null;
  return { position, actions: moves.map((move) => move.lan) };
}

export function writePgn(line: ChessLine): string {
  const board = new Chess(line.position);
  for (const action of line.actions) {
    if (!playUci(board, action)) throw new Error('Illegal study continuation');
  }
  if (board.isCheckmate())
    board.setHeader('Result', board.turn() === 'b' ? '1-0' : '0-1');
  else if (board.isDraw()) board.setHeader('Result', '1/2-1/2');
  return board.pgn();
}
