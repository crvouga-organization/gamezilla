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

function formatRun(cell: string, count: number): string {
  const token = CELL_TOKENS[cell] ?? '';
  return count === 1 ? token : `${count}${token}`;
}

export function encodeTrailRuns(trails: string): string {
  const length = trails.length;
  if (length === 0) return '';
  const out: string[] = [];
  let runCell = trails[0] ?? '';
  let runLength = 0;
  for (let index = 0; index < length; index++) {
    const cell = trails[index] ?? '';
    if (CELL_TOKENS[cell] === undefined)
      throw new Error('unknown Light Cycles trail cell');
    if (cell === runCell) {
      runLength++;
      continue;
    }
    out.push(formatRun(runCell, runLength));
    runCell = cell;
    runLength = 1;
  }
  out.push(formatRun(runCell, runLength));
  return out.join('');
}

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

function parseRunCount(
  encoded: string,
  start: number
): readonly [count: number, next: number] | null {
  const first = encoded.charCodeAt(start);
  if (!isDigit(first)) return [1, start];
  if (first === 48) return null;
  let end = encoded.length;
  for (let pos = start + 1; pos < encoded.length; pos++) {
    if (!isDigit(encoded.charCodeAt(pos))) {
      end = pos;
      break;
    }
  }
  const count = Number(encoded.slice(start, end));
  if (count < 2 || !Number.isSafeInteger(count) || end >= encoded.length)
    return null;
  return [count, end];
}

export function decodeTrailRuns(encoded: string, cells: number): string | null {
  const length = encoded.length;
  const runs: string[] = [];
  let total = 0;
  let previous = '';
  let index = 0;
  for (let step = 0; step < length; step++) {
    if (index >= length) break;
    const parsed = parseRunCount(encoded, index);
    if (parsed === null) return null;
    const [count, cellIndex] = parsed;
    const cell = TOKEN_CELLS[encoded[cellIndex] ?? ''];
    if (cell === undefined || cell === previous) return null;
    total += count;
    if (total > cells) return null;
    runs.push(cell.repeat(count));
    previous = cell;
    index = cellIndex + 1;
  }
  return total === cells && index === length ? runs.join('') : null;
}
