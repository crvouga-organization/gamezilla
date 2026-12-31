import { applyUci, loadChess } from './moves';

export function sanFromUci(fen: string, uci: string): string | null {
  const result = applyUci(fen, uci);
  return result.ok ? result.san : null;
}

export function applySan(fen: string, san: string) {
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
