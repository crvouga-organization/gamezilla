const CELL_TOKENS: Readonly<Record<string, string>> = {
  '.': '.',
  '0': 'a',
  '1': 'b',
  '2': 'c',
  '3': 'd',
};
const TOKEN_CELLS: Readonly<Record<string, string>> = {
  '.': '.',
  a: '0',
  b: '1',
  c: '2',
  d: '3',
};

function formatRun(token: string, count: number): string {
  return count === 1 ? token : `${count}${token}`;
}

export function encodeTrailRuns(trails: string): string {
  let encoded = '';
  let start = 0;
  for (let end = 1; end <= trails.length; end++) {
    if (trails.charCodeAt(end) === trails.charCodeAt(start)) continue;
    const token = CELL_TOKENS[trails.charAt(start)];
    if (token === undefined) throw new Error('unknown Light Cycles trail cell');
    encoded += formatRun(token, end - start);
    start = end;
  }
  return encoded;
}

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

function runCell(token: string, previous: string, count: number) {
  const cell = TOKEN_CELLS[token];
  // A singleton must omit its count. Adjacent runs of one owner must merge.
  return count === 1 || cell === previous ? undefined : cell;
}

export function decodeTrailRuns(encoded: string, cells: number): string | null {
  let trails = '';
  let previous = '';
  let count = 0;
  for (let index = 0; index < encoded.length; index++) {
    const code = encoded.charCodeAt(index);
    if (isDigit(code)) {
      count = count * 10 + (code - 48);
      if (count === 0 || count > cells - trails.length) return null;
      continue;
    }
    const cell = runCell(encoded.charAt(index), previous, count);
    if (cell === undefined || trails.length >= cells) return null;
    trails += count === 0 ? cell : cell.repeat(count);
    count = 0;
    previous = cell;
  }
  return count === 0 && trails.length === cells ? trails : null;
}
