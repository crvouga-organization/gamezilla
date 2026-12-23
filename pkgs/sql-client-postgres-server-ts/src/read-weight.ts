import type { Sql } from '@pkgs/sql-root-shared-ts/sql';

export const MAX_COMBINED_SQL_WEIGHT = 9_000;
export const HEAVY_READ_WEIGHT = 1_000;
const CTE_WEIGHT_PENALTY = 300;
const WINDOW_WEIGHT_PENALTY = 600;
const UNION_WEIGHT_PENALTY = 300;
const JOIN_WEIGHT_PENALTY = 150;

const WITH_HEAD = /^\s*with\b/i;
const WHITESPACE_RUN = /\s+/g;
const NULL_PROJECTION_PADDING =
  /\bcast\s*\(\s*null\s+as\s+[a-z0-9_ ]+\)|\bnull\s+as\s+[a-z0-9_]+/gi;
const WINDOW_CLAUSE = /\bover\s*\(/i;
const UNION_CLAUSE = /\bunion\b/gi;
const JOIN_CLAUSE = /\bjoin\b/gi;

function countMatches(text: string, pattern: RegExp): number {
  let count = 0;
  for (const _ of text.matchAll(pattern)) count += 1;
  return count;
}

export function readSqlWeight(text: string): number {
  const compactLength = text
    .replace(NULL_PROJECTION_PADDING, 'NULL')
    .replace(WHITESPACE_RUN, ' ')
    .trim().length;
  return compactLength + (WITH_HEAD.test(text) ? CTE_WEIGHT_PENALTY : 0);
}

export function estimateReadWeight(query: Sql<unknown>): number {
  const text = query.sql;
  let weight = readSqlWeight(text);
  if (WINDOW_CLAUSE.test(text)) weight += WINDOW_WEIGHT_PENALTY;
  weight += Math.min(
    900,
    countMatches(text, UNION_CLAUSE) * UNION_WEIGHT_PENALTY
  );
  weight += Math.min(
    600,
    countMatches(text, JOIN_CLAUSE) * JOIN_WEIGHT_PENALTY
  );
  return weight;
}
