import { assert } from '@platform/assert-shared/singleton';

/** The end of a failed package's output: Bun's summary and any crash. */
export const FAILURE_TAIL_CHARS = 4000;
/** Room for each failing test's own error, before that summary. */
export const FAILURE_BLOCK_CHARS = 4000;
/** Every failing test's error together, so a broad failure stays readable. */
export const FAILURE_EXCERPT_CHARS = 24_000;

const RESULT_LINE = /^\((?:pass|fail|skip|todo)\) /;
const FAIL_LINE = /^\(fail\) /;
const BOUNDARY_LINE = /^(?:::group::|::endgroup::)/;
const UNHANDLED_LINE = /^# Unhandled error/;

function clip(text: string, limit: number): string {
  return text.length <= limit
    ? text
    : `${text.slice(0, limit)}\n  … ${String(text.length - limit)} more characters`;
}

function blockStart(lines: readonly string[], end: number): number {
  let start = end;
  while (start > 0) {
    const previous = lines[start - 1] ?? '';
    if (RESULT_LINE.test(previous) || BOUNDARY_LINE.test(previous)) break;
    start -= 1;
  }
  return start;
}

function unhandledEnd(lines: readonly string[], start: number): number {
  let dashes = 0;
  for (let index = start + 1; index < lines.length; index++) {
    if (/^-{5,}$/.test((lines[index] ?? '').trim())) dashes += 1;
    if (dashes === 2) return index + 1;
  }
  return Math.min(lines.length, start + 40);
}

function failureBlocks(lines: readonly string[]): string[] {
  const blocks: string[] = [];
  lines.forEach((line, index) => {
    if (FAIL_LINE.test(line))
      blocks.push(
        lines
          .slice(blockStart(lines, index), index + 1)
          .join('\n')
          .trim()
      );
    else if (UNHANDLED_LINE.test(line))
      blocks.push(
        lines.slice(index, unhandledEnd(lines, index)).join('\n').trim()
      );
  });
  return [...new Set(blocks)].filter((block) => block !== '');
}

/**
 * The failing tests' own errors from a test command's output, each up to
 * `FAILURE_BLOCK_CHARS`, then its last `FAILURE_TAIL_CHARS`. Bun prints a
 * test's error just before its `(fail)` line, so the last characters alone
 * name only the tests that passed after it.
 */
export function failureExcerpt(output: string): string {
  const lines = output.replaceAll('\r\n', '\n').split('\n');
  const tail = output.slice(-FAILURE_TAIL_CHARS).trim();
  const kept: string[] = [];
  let used = 0;
  let omitted = 0;
  for (const block of failureBlocks(lines)) {
    const text = clip(block, FAILURE_BLOCK_CHARS);
    if (tail.includes(block)) continue;
    if (used + text.length + 2 > FAILURE_EXCERPT_CHARS) {
      omitted += 1;
      continue;
    }
    kept.push(text);
    used += text.length + 2;
  }
  if (omitted > 0)
    kept.push(`… ${String(omitted)} more failing tests left out`);
  const excerpt = [...kept, tail].filter((part) => part !== '').join('\n\n');
  assert.ok(
    excerpt.length <= FAILURE_EXCERPT_CHARS + FAILURE_TAIL_CHARS + 100,
    'failure excerpt stays within its budget'
  );
  return excerpt;
}
