export type MoveLine = readonly string[];
export type IndexedLine = { text: string; starts?: Uint32Array };
export type LineIndex = WeakMap<MoveLine, IndexedLine>;

function singleToken(move: string) {
  return move.length > 0 && !/[^!-~]/.test(move);
}

export function indexLine(labels: MoveLine): IndexedLine {
  if (labels.every(singleToken))
    return { text: ' ' + labels.join(' ').toLowerCase() + ' ' };
  const starts = new Uint32Array(labels.length + 1);
  let text = '';
  for (const [i, label] of labels.entries()) {
    starts[i] = text.length;
    text +=
      label.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase() + ' ';
  }
  starts[labels.length] = text.length;
  return { text, starts };
}

function tokenPly(text: string, term: string) {
  const at = text.indexOf(' ' + term + ' ');
  if (at < 0) return undefined;
  let ply = 1;
  for (let i = 1; i <= at + term.length; i++)
    if (text.charCodeAt(i) === 32) ply++;
  return ply;
}

export function findInLine({ text, starts }: IndexedLine, term: string) {
  if (!starts) return tokenPly(text, term);
  if (!text.includes(term)) return undefined;
  let end = 1;
  for (const start of starts) {
    const boundary = start + term.length + 1;
    for (let next = end; next < starts.length; next++) {
      if ((starts[next] ?? 0) >= boundary) break;
      end++;
    }
    if (end >= starts.length) return undefined;
    if (starts[end] === boundary && text.startsWith(term, start)) return end;
  }
  return undefined;
}

export const INDEX_PAGE = 96;

function moves(value: unknown): value is MoveLine {
  return (
    Array.isArray(value) &&
    value.every((label: unknown) => typeof label === 'string')
  );
}

function indexed(value: unknown): value is IndexedLine {
  return (
    !!value &&
    typeof value === 'object' &&
    'text' in value &&
    typeof value.text === 'string' &&
    (!('starts' in value) || value.starts instanceof Uint32Array)
  );
}

export const indexContract = {
  name: 'history-index',
  input: (value: unknown): value is readonly MoveLine[] =>
    Array.isArray(value) && value.length <= INDEX_PAGE && value.every(moves),
  output: (value: unknown): value is readonly IndexedLine[] =>
    Array.isArray(value) && value.length <= INDEX_PAGE && value.every(indexed),
};
