import { Chess } from 'chess.js';
import { parseFen } from './fen';
import { playUci } from './moves';
import { type Variant, variantLine } from './variant';

export type ChessLine = {
  readonly variant?: Variant | undefined;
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
  const variant = headers['Variant'];
  const moves = board.history({ verbose: true });
  if (moves.length > maxPlies) return null;
  const position = moves[0]?.before ?? board.fen();
  if (!moves.length && !headers['FEN']) return null;
  const actions = moves.map((move) => move.lan);
  if (!variant || variant === 'Standard') return { position, actions };
  return readVariant(position, actions, variant);
}

function readVariant(
  position: string,
  actions: readonly string[],
  variant: string
): ChessLine | null {
  if (variant !== 'Three-check' && variant !== 'King of the Hill') return null;
  return variantLine(position, actions, variant)
    ? { position, actions, variant }
    : null;
}

const results = { w: '1-0', b: '0-1', draw: '1/2-1/2' };

export function writePgn(line: ChessLine): string {
  const board = new Chess(line.position);
  for (const action of line.actions) {
    if (!playUci(board, action)) throw new Error('Illegal study continuation');
  }
  if (line.variant) {
    const status = variantLine(line.position, line.actions, line.variant);
    if (!status) throw new Error('Illegal variant line');
    board.setHeader('Variant', line.variant);
    board.setHeader('Result', status.result ? results[status.result] : '*');
  } else if (board.isCheckmate())
    board.setHeader('Result', board.turn() === 'b' ? '1-0' : '0-1');
  else if (board.isDraw()) board.setHeader('Result', '1/2-1/2');
  return board.pgn();
}
