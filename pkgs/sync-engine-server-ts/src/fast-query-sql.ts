type TokenKind = 'word' | 'ident' | 'string' | 'param' | 'op';

type SqlToken = {
  readonly kind: TokenKind;
  readonly value: string;
  readonly upper: string;
};

export type FastEntitySqlInfo = {
  readonly hasDeletedAtPredicate: boolean;
  readonly hasLimit: boolean;
};

export type FastResultSqlInfo = {
  readonly sources: readonly string[];
};

const FORBIDDEN_READ_KEYWORDS: ReadonlySet<string> = new Set([
  'INSERT',
  'UPDATE',
  'DELETE',
  'MERGE',
  'REPLACE',
  'CREATE',
  'ALTER',
  'DROP',
  'TRUNCATE',
  'GRANT',
  'REVOKE',
  'COPY',
  'CALL',
  'DO',
  'EXECUTE',
  'PREPARE',
  'VACUUM',
  'ANALYZE',
  'LOCK',
]);

const FROM_FUNCTION_KEYWORDS: ReadonlySet<string> = new Set([
  'EXTRACT',
  'TRIM',
  'SUBSTRING',
  'OVERLAY',
]);

const OUTER_CLAUSE_AFTER_WHERE: ReadonlySet<string> = new Set([
  'GROUP',
  'HAVING',
  'WINDOW',
  'ORDER',
  'LIMIT',
  'OFFSET',
  'FETCH',
  'FOR',
]);

const SET_OPERATOR_KEYWORDS: ReadonlySet<string> = new Set([
  'UNION',
  'INTERSECT',
  'EXCEPT',
]);

const CLAUSE_KEYWORDS: ReadonlySet<string> = new Set([
  'WHERE',
  'GROUP',
  'HAVING',
  'WINDOW',
  'ORDER',
  'LIMIT',
  'OFFSET',
  'FETCH',
  'FOR',
  'UNION',
  'INTERSECT',
  'EXCEPT',
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'FULL',
  'CROSS',
  'NATURAL',
  'ON',
  'USING',
]);

function isWordStart(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95
  );
}

function isWordPart(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return isWordStart(ch) || (code >= 48 && code <= 57) || code === 36;
}

function isDigit(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 48 && code <= 57;
}

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';
}

function scanQuoted(
  text: string,
  start: number,
  quote: "'" | '"'
): { readonly next: number; readonly value: string } | null {
  let out = '';
  let skipNext = false;
  for (let i = start + 1; i < text.length; i += 1) {
    if (skipNext) {
      skipNext = false;
      continue;
    }
    const ch = text[i];
    if (ch !== quote) {
      out += ch;
      continue;
    }
    if (text[i + 1] === quote) {
      out += quote;
      skipNext = true;
      continue;
    }
    return { next: i + 1, value: out };
  }
  return null;
}

function scanDollarParam(text: string, start: number): number | null {
  let end = start + 1;
  for (let i = start + 1; i < text.length; i += 1) {
    if (!isDigit(text[i] ?? '')) break;
    end = i + 1;
  }
  return end === start + 1 ? null : end;
}

function scanWord(text: string, start: number): number {
  let end = start + 1;
  for (let i = start + 1; i < text.length; i += 1) {
    if (!isWordPart(text[i] ?? '')) break;
    end = i + 1;
  }
  return end;
}

type TokenStep = {
  readonly token: SqlToken;
  readonly next: number;
};

function scanSingleToken(sqlText: string, index: number): TokenStep | null {
  const ch = sqlText[index] ?? '';
  if (ch === "'" || ch === '"') {
    const scanned = scanQuoted(sqlText, index, ch);
    if (scanned === null) return null;
    return {
      token: {
        kind: ch === "'" ? 'string' : 'ident',
        value: scanned.value,
        upper: ch === '"' ? scanned.value.toUpperCase() : '',
      },
      next: scanned.next,
    };
  }
  if (ch === '$') {
    const next = scanDollarParam(sqlText, index);
    if (next === null) return null;
    return {
      token: { kind: 'param', value: sqlText.slice(index, next), upper: '' },
      next,
    };
  }
  if (isWordStart(ch)) {
    const next = scanWord(sqlText, index);
    const value = sqlText.slice(index, next);
    return {
      token: { kind: 'word', value, upper: value.toUpperCase() },
      next,
    };
  }
  return { token: { kind: 'op', value: ch, upper: ch }, next: index + 1 };
}

function isCommentStart(sqlText: string, index: number): boolean {
  const ch = sqlText[index];
  const next = sqlText[index + 1];
  return (ch === '-' && next === '-') || (ch === '/' && next === '*');
}

function tokenizeReadSql(sqlText: string): readonly SqlToken[] | null {
  const tokens: SqlToken[] = [];
  let seenSemi = false;
  let cursor = 0;
  for (let step = 0; step < sqlText.length; step += 1) {
    if (cursor >= sqlText.length) break;
    const ch = sqlText[cursor] ?? '';
    if (isWhitespace(ch)) {
      cursor += 1;
      continue;
    }
    if (seenSemi || isCommentStart(sqlText, cursor)) return null;
    if (ch === ';') {
      seenSemi = true;
      cursor += 1;
      continue;
    }
    const next = scanSingleToken(sqlText, cursor);
    if (next === null) return null;
    tokens.push(next.token);
    cursor = next.next;
  }
  return tokens.length === 0 ? null : tokens;
}

function isWord(token: SqlToken | undefined, upper: string): boolean {
  return token?.kind === 'word' && token.upper === upper;
}

function isIdentOrWord(token: SqlToken | undefined): token is SqlToken {
  return (
    token !== undefined && (token.kind === 'word' || token.kind === 'ident')
  );
}

function isReadOnlyTokens(tokens: readonly SqlToken[]): boolean {
  const first = tokens[0];
  if (!isWord(first, 'SELECT') && !isWord(first, 'WITH')) {
    return false;
  }
  for (const token of tokens) {
    if (token.kind === 'word' && FORBIDDEN_READ_KEYWORDS.has(token.upper)) {
      return false;
    }
  }
  return true;
}

function matchCloseParen(
  tokens: readonly SqlToken[],
  openIndex: number
): number {
  let depth = 0;
  for (let i = openIndex; i < tokens.length; i += 1) {
    const val = tokens[i]?.value;
    if (val === '(') depth += 1;
    else if (val === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parenDelta(token: SqlToken): number {
  if (token.value === '(') return 1;
  if (token.value === ')') return -1;
  return 0;
}

function findOuterSelectIndex(tokens: readonly SqlToken[]): number {
  if (isWord(tokens[0], 'SELECT')) return 0;
  if (!isWord(tokens[0], 'WITH')) return -1;
  let depth = 0;
  for (let i = 1; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token === undefined) break;
    depth += parenDelta(token);
    if (depth === 0 && isWord(token, 'SELECT')) return i;
  }
  return -1;
}

function skipSelectModifiers(
  tokens: readonly SqlToken[],
  selectIndex: number
): number | null {
  let i = selectIndex + 1;
  if (isWord(tokens[i], 'ALL')) return i + 1;
  if (isWord(tokens[i], 'DISTINCT')) {
    i += 1;
    if (isWord(tokens[i], 'ON')) {
      i += 1;
      if (tokens[i]?.value !== '(') return null;
      const close = matchCloseParen(tokens, i);
      return close === -1 ? null : close + 1;
    }
  }
  return i;
}

type OuterClauseState = {
  whereStart: number;
  whereEnd: number;
  hasLimit: boolean;
  hasSetOp: boolean;
};

function applyOuterKeyword(
  upper: string,
  index: number,
  state: OuterClauseState
): void {
  if (SET_OPERATOR_KEYWORDS.has(upper)) {
    state.hasSetOp = true;
    return;
  }
  if (upper === 'WHERE' && state.whereStart === -1) {
    state.whereStart = index + 1;
  } else if (
    state.whereStart !== -1 &&
    state.whereEnd === -1 &&
    OUTER_CLAUSE_AFTER_WHERE.has(upper)
  ) {
    state.whereEnd = index;
  }
  if (upper === 'LIMIT') state.hasLimit = true;
}

function scanOuterClauses(
  tokens: readonly SqlToken[],
  projectionStart: number
): OuterClauseState {
  const state: OuterClauseState = {
    whereStart: -1,
    whereEnd: -1,
    hasLimit: false,
    hasSetOp: false,
  };
  let depth = 0;
  for (let i = projectionStart; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token === undefined) break;
    const delta = parenDelta(token);
    if (delta !== 0) {
      depth += delta;
      continue;
    }
    if (depth === 0 && token.kind === 'word') {
      applyOuterKeyword(token.upper, i, state);
      if (state.hasSetOp) break;
    }
  }
  if (state.whereStart !== -1 && state.whereEnd === -1) {
    state.whereEnd = tokens.length;
  }
  return state;
}

export function analyzeFastEntitySql(
  sqlText: string
): FastEntitySqlInfo | null {
  const tokens = tokenizeReadSql(sqlText);
  if (tokens === null || !isReadOnlyTokens(tokens)) return null;
  const selectIndex = findOuterSelectIndex(tokens);
  if (selectIndex === -1) return null;
  const projectionStart = skipSelectModifiers(tokens, selectIndex);
  if (projectionStart === null) return null;

  const clauses = scanOuterClauses(tokens, projectionStart);
  if (clauses.hasSetOp) return null;

  let hasDeletedAtPredicate = false;
  if (clauses.whereStart !== -1) {
    for (let i = clauses.whereStart; i < clauses.whereEnd; i += 1) {
      const token = tokens[i];
      if (isIdentOrWord(token) && token.value.toLowerCase() === 'deleted_at') {
        hasDeletedAtPredicate = true;
        break;
      }
    }
  }

  return {
    hasDeletedAtPredicate,
    hasLimit: clauses.hasLimit,
  };
}

function tokenName(token: SqlToken): string {
  return token.kind === 'word' ? token.value.toLowerCase() : token.value;
}

function skipOptionalParenList(
  tokens: readonly SqlToken[],
  index: number
): number | null {
  if (tokens[index]?.value !== '(') return index;
  const close = matchCloseParen(tokens, index);
  return close === -1 ? null : close + 1;
}

function skipMaterializedModifier(
  tokens: readonly SqlToken[],
  index: number
): number {
  let i = index;
  if (isWord(tokens[i], 'NOT')) i += 1;
  if (isWord(tokens[i], 'MATERIALIZED')) i += 1;
  return i;
}

function parseSingleCte(
  tokens: readonly SqlToken[],
  start: number,
  ctes: Set<string>
): number | null {
  const nameToken = tokens[start];
  if (!isIdentOrWord(nameToken)) return null;
  ctes.add(tokenName(nameToken));
  const afterCols = skipOptionalParenList(tokens, start + 1);
  if (afterCols === null || !isWord(tokens[afterCols], 'AS')) return null;
  const bodyOpen = skipMaterializedModifier(tokens, afterCols + 1);
  if (tokens[bodyOpen]?.value !== '(') return null;
  const closeBody = matchCloseParen(tokens, bodyOpen);
  return closeBody === -1 ? null : closeBody + 1;
}

function parseWithClause(
  tokens: readonly SqlToken[],
  withIndex: number,
  ctes: Set<string>
): boolean {
  let cursor = withIndex + 1;
  if (isWord(tokens[cursor], 'RECURSIVE')) cursor += 1;
  for (let count = 0; count < tokens.length; count += 1) {
    if (cursor >= tokens.length) return false;
    const next = parseSingleCte(tokens, cursor, ctes);
    if (next === null) return false;
    cursor = next;
    if (tokens[cursor]?.value !== ',') return true;
    cursor += 1;
  }
  return false;
}

function collectCteNames(tokens: readonly SqlToken[]): Set<string> | null {
  const ctes = new Set<string>();
  for (let i = 0; i < tokens.length; i += 1) {
    if (!isWord(tokens[i], 'WITH')) continue;
    if (!parseWithClause(tokens, i, ctes)) return null;
  }
  return ctes;
}

function hasFromFunctionCall(tokens: readonly SqlToken[]): boolean {
  for (let i = 0; i < tokens.length - 1; i += 1) {
    const token = tokens[i];
    if (
      token?.kind === 'word' &&
      FROM_FUNCTION_KEYWORDS.has(token.upper) &&
      tokens[i + 1]?.value === '('
    ) {
      return true;
    }
  }
  return false;
}

function skipOptionalAlias(tokens: readonly SqlToken[], start: number): number {
  const next = tokens[start];
  if (next === undefined) return start;
  if (isWord(next, 'AS')) {
    return isIdentOrWord(tokens[start + 1]) ? start + 2 : start;
  }
  if (isIdentOrWord(next) && !CLAUSE_KEYWORDS.has(next.upper)) {
    return start + 1;
  }
  return start;
}

function resolveQualifiedTable(
  tokens: readonly SqlToken[],
  start: number
): { readonly table: SqlToken; readonly next: number } | null {
  const first = tokens[start];
  if (!isIdentOrWord(first) || tokens[start + 1]?.value === '(') return null;
  if (tokens[start + 1]?.value !== '.') {
    return { table: first, next: start + 1 };
  }
  const second = tokens[start + 2];
  if (!isIdentOrWord(second) || tokens[start + 3]?.value === '(') return null;
  return { table: second, next: start + 3 };
}

function readTableTarget(
  tokens: readonly SqlToken[],
  start: number,
  tables: Set<string>
): boolean {
  const idx = isWord(tokens[start], 'ONLY') ? start + 1 : start;
  if (isWord(tokens[idx], 'LATERAL')) return false;
  if (tokens[idx]?.value === '(') return true;
  const resolved = resolveQualifiedTable(tokens, idx);
  if (resolved === null) return false;
  tables.add(tokenName(resolved.table));
  const afterAlias = skipOptionalAlias(tokens, resolved.next);
  return tokens[afterAlias]?.value !== ',';
}

function isTableKeywordAt(tokens: readonly SqlToken[], index: number): boolean {
  const token = tokens[index];
  if (isWord(token, 'JOIN')) return true;
  if (!isWord(token, 'FROM')) return false;
  return !isWord(tokens[index - 1], 'DISTINCT');
}

function collectReferencedTables(
  tokens: readonly SqlToken[]
): Set<string> | null {
  const tables = new Set<string>();
  for (let i = 0; i < tokens.length; i += 1) {
    if (!isTableKeywordAt(tokens, i)) continue;
    if (!readTableTarget(tokens, i + 1, tables)) return null;
  }
  return tables;
}

export function analyzeFastResultSql(
  sqlText: string
): FastResultSqlInfo | null {
  const tokens = tokenizeReadSql(sqlText);
  if (tokens === null || !isReadOnlyTokens(tokens)) return null;
  if (hasFromFunctionCall(tokens)) return null;
  const ctes = collectCteNames(tokens);
  if (ctes === null) return null;
  const tables = collectReferencedTables(tokens);
  if (tables === null) return null;

  const sources = [...tables].filter((name) => !ctes.has(name)).sort();
  return { sources };
}
