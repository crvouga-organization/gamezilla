import { Chess } from 'chess.js';
import { line960 } from './chess960';
import { parseFen } from './fen';
import { playUci } from './moves';
import { type Variant, variantLine } from './variant';

export type ChessLine = {
  readonly variant?: Variant | undefined;
  readonly position: string;
  readonly actions: readonly string[];
};
const NOTATION_LIMIT = 32768;

export function readNotation(
  input: string,
  maxPlies: number
): ChessLine | null {
  const text = input.trim();
  if (!text || text.length > NOTATION_LIMIT) return null;
  try {
    if (/^\[Variant "Chess960"\]$/m.test(text)) return read960(text, maxPlies);
    if (/^\S+ [wb] [A-Ha-h]{1,4} /.test(text) && line960(text, []))
      return { position: text, actions: [], variant: 'Chess960' };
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
  if (line.variant === 'Chess960') return write960(line);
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

function read960(text: string, limit: number): ChessLine | null {
  const position = /^\[FEN "([^"]+)"\]$/m.exec(text)?.[1];
  if (!position) return null;
  const tokens = text
    .replace(/^\[\w+ "[^"\n]*"\]\s*/gm, '')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\d+\.(?:\.\.)?/g, ' ')
    .trim()
    .split(/\s+/);
  if (['1-0', '0-1', '1/2-1/2', '*'].includes(tokens.at(-1) ?? ''))
    tokens.pop();
  if (tokens.length > limit) return null;
  const line = line960(position, tokens, true);
  return line
    ? { position, variant: 'Chess960', actions: line.moves.map((m) => m.uci) }
    : null;
}

function write960(line: ChessLine) {
  const state = line960(line.position, line.actions);
  if (!state) throw new Error('Illegal Chess960 game');
  const result = state.result ? results[state.result] : '*';
  const fields = line.position.split(' ');
  const offset = Number(fields[1] === 'b');
  const body = state.moves.map(({ san }, i) => {
    const number = Number(fields[5]) + Math.floor((offset + i) / 2);
    if ((offset + i) % 2 === 0) return number + '. ' + san;
    return i === 0 ? number + '... ' + san : san;
  });
  return [
    '[Variant "Chess960"]',
    '[SetUp "1"]',
    '[FEN "' + line.position + '"]',
    '[Result "' + result + '"]',
    '',
    [...body, result].join(' '),
  ].join('\n');
}
