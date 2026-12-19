function sanMove(label: string) {
  const lower = label.toLowerCase();
  if (/^0-0(?:-0)?[+#]?$/.test(label)) return label.replaceAll('0', 'o');
  if (label.startsWith('B') && lower.startsWith('bx'))
    return 'B' + lower.slice(1);
  return lower;
}

function numberedPrefix(token: string) {
  const number = /^([1-9]\d*)\.(\.\.)?/.exec(token);
  if (!number) return undefined;
  return {
    ply: 2 * (Number(number[1]) - 1) + (number[2] ? 1 : 0),
    move: token.slice(number[0].length),
  };
}

function mainLine(term: string) {
  let depth = 0;
  let line = '';
  for (const [token] of term.matchAll(/\{[^{}]*\}|[{}()]|[^{}()]+/g)) {
    if (/^[{}]$/.test(token)) return undefined;
    if (token === '(') depth++;
    else if (token === ')') {
      if (!depth) return undefined;
      depth--;
      if (!depth) line += ' ';
    } else if (!depth) line += token.startsWith('{') ? ' ' : token;
  }
  if (depth) return undefined;
  return line
    .replace(/\$\d+/g, ' ')
    .trim()
    .replace(/\s+(?:\*|1-0|0-1|1\/2-1\/2)$/, '')
    .replace(/([a-zA-Z0-9+#])\s*[!?]{1,2}(?=\s|$)/g, '$1');
}

function numberedLine(term: string) {
  const line = mainLine(term);
  if (!line) return undefined;
  return readMoves(line.split(/\s+/));
}

function readMoves(tokens: readonly string[]) {
  const moves: string[] = [];
  let start: number | undefined;
  let pending = false;
  for (const token of tokens) {
    const prefix = numberedPrefix(token);
    if (prefix) {
      if (pending) return undefined;
      start ??= prefix.ply - moves.length;
      if (start < 0 || prefix.ply !== start + moves.length) return undefined;
    }
    const move = prefix?.move ?? token;
    pending = !move;
    if (move) moves.push(move);
  }
  if (pending || start === undefined) return undefined;
  return { start, moves };
}

function numberedPly(
  labels: readonly string[],
  line: ReturnType<typeof numberedLine>
) {
  if (!line) return undefined;
  const { start, moves } = line;
  for (const [i, move] of moves.entries()) {
    const label = labels[start + i];
    if (!label || sanMove(label) !== sanMove(move)) return undefined;
  }
  return start + moves.length;
}

export function historyNotation(
  labels: readonly string[],
  numbered = false,
  parse = numberedLine
) {
  const ends = new Map<number, number>();
  const starts: number[] = [];
  let text = '';
  for (const [index, label] of labels.entries()) {
    if (index > 0) text += ' ';
    starts.push(text.length);
    text += label.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
    ends.set(text.length, index + 1);
  }
  return (term: string): number | undefined => {
    if (!term) return undefined;
    if (numbered && term.includes('.')) return numberedPly(labels, parse(term));
    for (const start of starts) {
      const ply = ends.get(start + term.length);
      if (ply !== undefined && text.startsWith(term, start)) return ply;
    }
    return undefined;
  };
}

export function historyMoveIndex() {
  let previous: string | undefined;
  let line: ReturnType<typeof numberedLine>;
  function parse(term: string) {
    if (term !== previous) {
      line = numberedLine(term);
      previous = term;
    }
    return line;
  }
  type Find = ReturnType<typeof historyNotation>;
  const plain = new WeakMap<readonly string[], Find>();
  const withNumbers = new WeakMap<readonly string[], Find>();
  return (moves?: readonly string[], numbered = false) => {
    if (!moves?.length) return undefined;
    const indexes = numbered ? withNumbers : plain;
    const known = indexes.get(moves);
    if (known) return known;
    const find = historyNotation(moves, numbered, parse);
    indexes.set(moves, find);
    return find;
  };
}
