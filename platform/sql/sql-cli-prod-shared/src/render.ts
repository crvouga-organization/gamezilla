import type { ProdSqlResult } from './protocol';

const MAX_WIDTH = 60;

export function renderProdSqlResult(
  result: ProdSqlResult,
  format: 'table' | 'json'
): string {
  if (format === 'json') return JSON.stringify(result, null, 2);
  if (!result.ok && result.refused)
    return `!!! PROD SQL REFUSED — SAFETY CHECK FAILED !!!\n${result.error}`;
  if (!result.ok) return `error: ${result.error}`;
  const body = result.rows.map((row) => row.map(cellText));
  const widths = result.columns.map((column, index) =>
    Math.min(
      MAX_WIDTH,
      Math.max(column.length, ...body.map((row) => row[index]?.length ?? 0))
    )
  );
  const line = (row: readonly string[]) =>
    row
      .map((cell, index) => fit(cell, widths[index] ?? 0))
      .join(' | ')
      .trimEnd();
  const count = result.rows.length;
  return [
    line(result.columns),
    widths.map((width) => '-'.repeat(width)).join('-+-'),
    ...body.map(line),
    `(${count} row${count === 1 ? '' : 's'}${result.truncated ? ', truncated' : ''}, ${result.elapsedMs} ms)`,
  ].join('\n');
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '∅';
  if (typeof value === 'string') return value.replace(/\s+/g, ' ');
  return JSON.stringify(value);
}

function fit(text: string, width: number): string {
  const clipped = text.length > width ? `${text.slice(0, width - 1)}…` : text;
  return clipped.padEnd(width);
}
