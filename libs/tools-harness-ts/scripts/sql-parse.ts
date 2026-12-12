import { Parser } from 'node-sql-parser/build/postgresql';
import { boundedTreeWalk } from './bounded-walk';

export type Node = Record<string, unknown>;

export type Parsed = {
  readonly pg: readonly Node[] | null;
  readonly pgError: string | null;
  readonly insertAlias: string | null;
};

const TOKEN =
  /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|[A-Za-z_][A-Za-z0-9_$]*|\?|\s+|[\s\S]/g;
const SKIPPED = /^(?:\s|--|\/\*)/;
const LOCK_STRENGTH = new Set(['update', 'share']);
const LOCK_LIMIT = 64;

const parser = new Parser();
const cache = new Map<string, Parsed>();

export function isNode(value: unknown): value is Node {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function resetSqlAnalysisCache(): void {
  cache.clear();
}

export function sqlParseCount(): number {
  return cache.size;
}

type Tokens = {
  readonly all: string[];
  readonly code: readonly number[];
};

function tokensOf(sql: string): Tokens {
  const all = sql.match(TOKEN) ?? [];
  const code = all.flatMap((token, index) =>
    SKIPPED.test(token) ? [] : [index]
  );
  return { all, code };
}

function word(tokens: Tokens, position: number): string {
  const index = tokens.code[position];
  return index === undefined ? '' : (tokens.all[index] ?? '').toLowerCase();
}

function replace(tokens: Tokens, position: number, text: string): void {
  const index = tokens.code[position];
  if (index !== undefined) tokens.all[index] = text;
}

function listEnd(tokens: Tokens, start: number): number {
  let position = start + 1;
  for (let step = 0; step < LOCK_LIMIT; step++) {
    if (word(tokens, position) !== ',') return position;
    position += 2;
  }
  return position;
}

function lockEnd(tokens: Tokens, start: number): number | null {
  if (word(tokens, start) !== 'for') return null;
  if (!LOCK_STRENGTH.has(word(tokens, start + 1))) return null;
  let position = start + 2;
  if (word(tokens, position) === 'of') position = listEnd(tokens, position + 1);
  if (word(tokens, position) === 'nowait') return position + 1;
  if (word(tokens, position) === 'skip') return position + 2;
  return position;
}

function dropLocks(tokens: Tokens): void {
  for (const position of tokens.code.keys()) {
    const end = lockEnd(tokens, position);
    if (end === null) continue;
    for (let at = position; at < end; at++) replace(tokens, at, '');
  }
}

function insertAliasOf(tokens: Tokens): string | null {
  if (word(tokens, 0) !== 'insert' || word(tokens, 1) !== 'into') return null;
  if (word(tokens, 3) !== 'as') return null;
  const alias = word(tokens, 4);
  replace(tokens, 3, '');
  replace(tokens, 4, '');
  return alias;
}

function keywordIdentifier(tokens: Tokens, position: number): boolean {
  const current = word(tokens, position);
  if (current === 'locked') return word(tokens, position - 1) === 'as';
  return current === 'at' && word(tokens, position + 1) !== 'time';
}

function quoteKeywords(tokens: Tokens): void {
  for (const position of tokens.code.keys()) {
    if (keywordIdentifier(tokens, position))
      replace(tokens, position, `"${word(tokens, position)}"`);
  }
}

function numbered(all: readonly string[]): string {
  let param = 0;
  return all
    .map((token) => {
      if (token !== '?') return token;
      param += 1;
      return `$${String(param)}`;
    })
    .join('');
}

function castEnd(tokens: Tokens, start: number): number | null {
  if (word(tokens, start) !== ':' || word(tokens, start + 1) !== ':')
    return null;
  const array = word(tokens, start + 3) === '[';
  return array ? start + 5 : start + 3;
}

function dropEngineSyntax(tokens: Tokens): void {
  for (const position of tokens.code.keys()) {
    if (word(tokens, position) === 'select') {
      if (word(tokens, position + 1) === 'from')
        replace(tokens, position, 'select 1');
      continue;
    }
    const end = castEnd(tokens, position);
    if (end === null) continue;
    for (let at = position; at < end; at++) replace(tokens, at, '');
  }
}

function portable(
  sql: string,
  engine: boolean
): { text: string; insertAlias: string | null } {
  const tokens = tokensOf(sql);
  if (engine) dropEngineSyntax(tokens);
  dropLocks(tokens);
  const insertAlias = insertAliasOf(tokens);
  quoteKeywords(tokens);
  return { text: numbered(tokens.all), insertAlias };
}

function parseError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\s+/g, ' ').slice(0, 180);
}

function swallowedCross(left: unknown, right: unknown): boolean {
  if (!isNode(left) || !isNode(right)) return false;
  if (String(left['as']).toLowerCase() !== 'cross') return false;
  if (right['join'] !== 'INNER JOIN') return false;
  return right['on'] == null && right['using'] == null;
}

function repairCrossJoins(items: readonly unknown[]): void {
  for (const [index, left] of items.entries()) {
    const right = items[index + 1];
    if (!isNode(left) || !isNode(right) || !swallowedCross(left, right))
      continue;
    left['as'] = null;
    right['join'] = 'CROSS JOIN';
  }
}

function repaired(ast: Node): Node {
  boundedTreeWalk<unknown>(
    [ast],
    (value) =>
      value !== null && typeof value === 'object'
        ? Object.values(value).filter((child) => child !== undefined)
        : [],
    (value) => {
      if (isNode(value) && Array.isArray(value['from']))
        repairCrossJoins(value['from']);
    }
  );
  return ast;
}

function astify(text: string): readonly Node[] {
  const ast: unknown = parser.astify(text, { database: 'postgresql' });
  const statements = Array.isArray(ast) ? ast : [ast];
  return statements.filter(isNode).map(repaired);
}

function parse(sql: string, engine: boolean): Parsed {
  const { text, insertAlias } = portable(sql, engine);
  try {
    return { pg: astify(text), pgError: null, insertAlias };
  } catch (error) {
    return { pg: null, pgError: parseError(error), insertAlias };
  }
}

export function parseCached(sql: string, engine: boolean): Parsed {
  const key = `${engine ? 'engine' : 'portable'}\n${sql}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const result = parse(sql, engine);
  cache.set(key, result);
  return result;
}

export function parseCreateTable(text: string): Node | null {
  try {
    return astify(text)[0] ?? null;
  } catch {
    return null;
  }
}
