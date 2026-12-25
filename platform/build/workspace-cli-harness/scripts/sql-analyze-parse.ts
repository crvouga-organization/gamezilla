import {
  AGNOSTIC_SQL_BANS,
  NONDETERMINISTIC_SQL_BANS,
} from '@pkgs/sql-client-root-shared-ts/agnostic-sql';
import { Parser } from 'node-sql-parser';
import type { Ctx, Node } from './sql-analyze-nodes';
import { isNode } from './sql-analyze-nodes';

type ParseHit = {
  readonly pg: Node[] | null;
  readonly pgError: string | null;
};

type Scan =
  | { readonly kind: 'param' }
  | { readonly kind: 'copy'; readonly text: string; readonly next: number };

function createParseState(): {
  parser: Parser | null;
  parseCount: number;
  parsed: Map<string, ParseHit>;
} {
  return { parser: null, parseCount: 0, parsed: new Map() };
}

const parseState = createParseState();

export function resetSqlAnalysisCache(): void {
  parseState.parsed.clear();
  parseState.parseCount = 0;
}

export function sqlParseCount(): number {
  return parseState.parseCount;
}

function sqlParser(): Parser {
  if (parseState.parser !== null) return parseState.parser;
  parseState.parser = new Parser();
  return parseState.parser;
}

export function engineParseGap(sql: string): boolean {
  if (/\bfor\s+update\b/i.test(sql)) return true;
  if (sql.includes('::')) return true;
  if (/\$\$|\$[A-Za-z][A-Za-z0-9_]*\$/.test(sql)) return true;
  if (/\b(?:pg_|jsonb_)[a-z0-9_]*\s*\(/i.test(sql)) return true;
  return /\binsert\s+into\b[\s\S]{0,160}\bas\s+[A-Za-z_][A-Za-z0-9_]*\s*\(/i.test(
    sql
  );
}

export function snippet(sql: string): string {
  const text = sql.replace(/\s+/g, ' ').trim();
  return text.length > 140 ? `${text.slice(0, 140)}…` : text;
}

function copySpan(
  sql: string,
  from: number,
  found: { readonly at: number; readonly extra: number }
): Scan {
  const stop = found.at < 0 ? sql.length : found.at + found.extra;
  return { kind: 'copy', text: sql.slice(from, stop), next: stop };
}

function lineComment(sql: string, index: number): Scan {
  return copySpan(sql, index, { at: sql.indexOf('\n', index), extra: 0 });
}

function blockComment(sql: string, index: number): Scan {
  return copySpan(sql, index, {
    at: sql.indexOf('*/', index + 2),
    extra: 2,
  });
}

function copyQuote(sql: string, index: number, quote: string): Scan {
  let cursor = index + 1;
  for (let steps = 0; steps < sql.length; steps += 1) {
    if (cursor >= sql.length) break;
    if (doubledQuote(sql, cursor, quote)) {
      cursor += 2;
      continue;
    }
    if (sql[cursor] === quote) {
      cursor += 1;
      break;
    }
    cursor += 1;
  }
  return { kind: 'copy', text: sql.slice(index, cursor), next: cursor };
}

function doubledQuote(sql: string, cursor: number, quote: string): boolean {
  return sql[cursor] === quote && sql[cursor + 1] === quote;
}

function markedScan(
  sql: string,
  index: number,
  char: string,
  next: string
): Scan | null {
  if (char === '-' && next === '-') return lineComment(sql, index);
  if (char === '/' && next === '*') return blockComment(sql, index);
  return null;
}

function scanAt(sql: string, index: number): Scan {
  const char = sql[index] ?? '';
  const next = sql[index + 1] ?? '';
  const marked = markedScan(sql, index, char, next);
  if (marked !== null) return marked;
  if (char === "'" || char === '"') return copyQuote(sql, index, char);
  if (char === '?') return { kind: 'param' };
  return { kind: 'copy', text: char, next: index + 1 };
}

export function placeholdersToDollars(sql: string): string {
  let out = '';
  let index = 0;
  let param = 1;
  const limit = sql.length + 1;
  for (let steps = 0; steps < limit; steps += 1) {
    if (index >= sql.length) return out;
    const step = scanAt(sql, index);
    if (step.kind === 'param') {
      out += `$${String(param)}`;
      param += 1;
      index += 1;
      continue;
    }
    out += step.text;
    index = step.next;
  }
  return out;
}

function parseError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\s+/g, ' ').slice(0, 180);
}

function normalize(ast: unknown): Node[] {
  if (Array.isArray(ast)) return ast.filter(isNode);
  return isNode(ast) ? [ast] : [];
}

export function parseCached(sql: string): ParseHit {
  const hit = parseState.parsed.get(sql);
  if (hit !== undefined) return hit;
  parseState.parseCount += 1;
  const result = parsePostgres(sql);
  parseState.parsed.set(sql, result);
  return result;
}

function parsePostgres(sql: string): ParseHit {
  try {
    return {
      pg: normalize(
        sqlParser().astify(placeholdersToDollars(sql), {
          database: 'postgresql',
        })
      ),
      pgError: null,
    };
  } catch (error) {
    return { pg: null, pgError: parseError(error) };
  }
}

function banDynamicIdent(sql: string, ctx: Ctx): void {
  if (!/\b(?:from|join|into|update|table)\s+\?/i.test(sql)) return;
  ctx.report.add(
    'sql-dynamic-ident',
    'A bound value stands where a table name belongs. Fix: interpolate ident() of a static name. Values cannot become identifiers.'
  );
}

function banNondeterministic(sql: string, ctx: Ctx): void {
  if (ctx.engine && ctx.fixture) return;
  for (const ban of NONDETERMINISTIC_SQL_BANS) {
    if (!ban.re.test(sql)) continue;
    ctx.report.add(
      'sql-nondeterministic',
      `${ban.kind} is not deterministic. Fix: pass the value from the application instead of asking the database for it.`
    );
  }
}

function banAgnostic(sql: string, ctx: Ctx): void {
  if (ctx.engine) return;
  for (const ban of AGNOSTIC_SQL_BANS) {
    if (!ban.re.test(sql)) continue;
    ctx.report.add(
      'sql-engine-dialect',
      `${ban.kind} is not in the shared SQLite and Postgres subset. Fix: use the portable spelling, or move this statement into an engine-boundary file.`
    );
  }
  banOpenConflict(sql, ctx);
}

function banOpenConflict(sql: string, ctx: Ctx): void {
  if (!/\bon\s+conflict\s+do\b/i.test(sql)) return;
  if (/\bon\s+conflict\s*\(/i.test(sql)) return;
  ctx.report.add(
    'sql-unsupported',
    'ON CONFLICT without a column list infers a different target on SQLite and Postgres. Fix: write ON CONFLICT (id) or the real unique columns.'
  );
}

export function textBans(sql: string, ctx: Ctx): void {
  banDynamicIdent(sql, ctx);
  banNondeterministic(sql, ctx);
  banAgnostic(sql, ctx);
}
