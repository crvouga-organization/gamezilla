import { line960 } from './chess960';
import { chess960Fen, chess960Start, withStart } from './chess960-position';
import { applyUci, loadChess } from './moves';

export function sanFromUci(fen: string, uci: string): string | null {
  const result = applyUci(fen, uci);
  return result.ok ? result.san : null;
}

function applySan960(fen: string, san: string, start: number) {
  try {
    const line = line960(chess960Fen(fen), [san], true);
    const move = line?.moves[0];
    if (!line || !move) return null;
    return { uci: move.uci, san: move.san, fen: withStart(line.fen, start) };
  } catch {
    return null;
  }
}

export function applySan(fen: string, san: string) {
  const start = chess960Start(fen);
  if (start !== null) return applySan960(fen, san.trim(), start);
  const chess = loadChess(fen);
  if (chess === null) return null;
  try {
    const move = chess.move(san.trim());
    if (move.from === move.to) return null;
    return { uci: move.lan, san: move.san, fen: move.after };
  } catch {
    return null;
  }
}

export function uciFromSan(fen: string, san: string): string | null {
  return applySan(fen, san)?.uci ?? null;
}

const clockTag = /\[%(?:clk|emt)[ \t]+\d+:[0-5]\d:[0-5]\d(?:\.\d+)?\]/u;

function stripLine(line: string): string {
  if (!clockTag.test(line)) return line;
  return line
    .split(clockTag)
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ');
}

export function withoutClockTags(text: string): string {
  if (!clockTag.test(text)) return text;
  return text
    .split(/\r\n?|\n/u)
    .map(stripLine)
    .join('\n')
    .trim();
}
