import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export type CoverageRange = {
  readonly startOffset: number;
  readonly endOffset: number;
  readonly count: number;
};

export type CoveredFunction = { readonly ranges: readonly CoverageRange[] };

const BASE64 =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const DIGITS = new Map([...BASE64].map((letter, value) => [letter, value]));

/** Marks the characters V8 reports as run. An inner range overrides the range around it. */
export function markExecuted(
  executed: Uint8Array,
  functions: readonly CoveredFunction[]
): void {
  const take = new Uint8Array(executed.length);
  const ranges = functions
    .flatMap((entry) => entry.ranges)
    .sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
  for (const range of ranges)
    take.fill(range.count > 0 ? 1 : 0, range.startOffset, range.endOffset);
  for (let at = 0; at < take.length; at++)
    if (take[at] === 1) executed[at] = 1;
}

function decodeSegment(segment: string): number[] {
  const values: number[] = [];
  let value = 0;
  let shift = 0;
  for (const letter of segment) {
    const digit = DIGITS.get(letter);
    if (digit === undefined) throw new Error('Malformed source map segment');
    value += (digit & 31) << shift;
    if ((digit & 32) !== 0) {
      shift += 5;
      continue;
    }
    values.push((value & 1) === 1 ? -(value >>> 1) : value >>> 1);
    value = 0;
    shift = 0;
  }
  assert(shift === 0, 'a source map segment must end on a complete value');
  return values;
}

export type SourceMapping = {
  readonly offset: number;
  readonly source: number;
  readonly line: number;
  readonly column: number;
};

/** Reads source map `mappings` into generated character offsets. Lines and columns are one-based. */
export function decodeMappings(
  mappings: string,
  code: string
): readonly SourceMapping[] {
  const out: SourceMapping[] = [];
  let source = 0;
  let line = 0;
  let column = 0;
  let lineStart = 0;
  for (const group of mappings.split(';')) {
    let generated = 0;
    for (const segment of group.split(',')) {
      if (segment === '') continue;
      const [move = 0, toSource, toLine = 0, toColumn = 0] =
        decodeSegment(segment);
      generated += move;
      if (toSource === undefined) continue;
      source += toSource;
      line += toLine;
      column += toColumn;
      out.push({
        offset: lineStart + generated,
        source,
        line: line + 1,
        column: column + 1,
      });
    }
    const next = code.indexOf('\n', lineStart);
    lineStart = next < 0 ? code.length : next + 1;
  }
  return out;
}
