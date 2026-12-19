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

function numberedLine(term: string) {
  const moves: string[] = [];
  let start: number | undefined;
  let pending = false;
  for (const token of term.trim().split(/\s+/)) {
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

function numberedPly(labels: readonly string[], term: string) {
  const line = numberedLine(term);
  if (!line) return undefined;
  const { start, moves } = line;
  for (const [i, move] of moves.entries()) {
    const label = labels[start + i];
    if (!label || sanMove(label) !== sanMove(move)) return undefined;
  }
  return start + moves.length;
}

export function historyNotation(labels: readonly string[], numbered = false) {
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
    if (numbered && term.includes('.')) return numberedPly(labels, term);
    for (const start of starts) {
      const ply = ends.get(start + term.length);
      if (ply !== undefined && text.startsWith(term, start)) return ply;
    }
    return undefined;
  };
}

export function historyMoveIndex() {
  type Find = ReturnType<typeof historyNotation>;
  const plain = new WeakMap<readonly string[], Find>();
  const withNumbers = new WeakMap<readonly string[], Find>();
  return (moves?: readonly string[], numbered = false) => {
    if (!moves?.length) return undefined;
    const indexes = numbered ? withNumbers : plain;
    const known = indexes.get(moves);
    if (known) return known;
    const find = historyNotation(moves, numbered);
    indexes.set(moves, find);
    return find;
  };
}
