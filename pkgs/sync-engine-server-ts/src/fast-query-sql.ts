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
  for (let i = start + 1; i < text.length; i += 1) {
    const ch = text[i];
    if (ch !== quote) {
      out += ch;
      continue;
    }
    if (text[i + 1] === quote) {
      out += quote;
      i += 1;
      continue;
    }
    return { next: i + 1, value: out };
  }
  return null;
}

function scanDollarParam(text: string, start: number): number | null {
  let i = start + 1;
  while (i < text.length && isDigit(text[i] ?? '')) i += 1;
  return i === start + 1 ? null : i;
}

function scanWord(text: string, start: number): number {
  let i = start + 1;
  while (i < text.length && isWordPart(text[i] ?? '')) i += 1;
  return i;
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
  let i = 0;
  while (i < sqlText.length) {
    const ch = sqlText[i] ?? '';
    if (isWhitespace(ch)) {
      i += 1;
      continue;
    }
    if (seenSemi || isCommentStart(sqlText, i)) return null;
    if (ch === ';') {
      seenSemi = true;
      i += 1;
      continue;
    }
    const step = scanSingleToken(sqlText, i);
    if (step === null) return null;
    tokens.push(step.token);
    i = step.next;
  }
  return tokens.length === 0 ? null : tokens;
}

function isReadOnlyTokens(tokens: readonly SqlToken[]): boolean {
  const first = tokens[0];
  if (
    first === undefined ||
    first.kind !== 'word' ||
    (first.upper !== 'SELECT' && first.upper !== 'WITH')
  ) {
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

function findOuterSelectIndex(tokens: readonly SqlToken[]): number {
  const first = tokens[0];
  if (first === undefined || first.kind !== 'word') return -1;
  if (first.upper === 'SELECT') return 0;
  if (first.upper !== 'WITH') return -1;
  let depth = 0;
  for (let i = 1; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token === undefined) break;
    if (token.value === '(') depth += 1;
    else if (token.value === ')') depth -= 1;
    else if (depth === 0 && token.kind === 'word' && token.upper === 'SELECT') {
      return i;
    }
  }
  return -1;
}

function skipSelectModifiers(
  tokens: readonly SqlToken[],
  selectIndex: number
): number | null {
  let i = selectIndex + 1;
  const next = tokens[i];
  if (next?.kind === 'word' && next.upper === 'ALL') return i + 1;
  if (next?.kind === 'word' && next.upper === 'DISTINCT') {
    i += 1;
    if (tokens[i]?.kind === 'word' && tokens[i]?.upper === 'ON') {
      i += 1;
      if (tokens[i]?.value !== '(') return null;
      const close = matchCloseParen(tokens, i);
      if (close === -1) return null;
      return close + 1;
    }
  }
  return i;
}

function isIdentOrWord(token: SqlToken | undefined): token is SqlToken {
  return (
    token !== undefined && (token.kind === 'word' || token.kind === 'ident')
  );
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
    if (token.value === '(') depth += 1;
    else if (token.value === ')') depth -= 1;
    else if (depth === 0 && token.kind === 'word') {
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

function parseSingleCte(
  tokens: readonly SqlToken[],
  start: number,
  ctes: Set<string>
): number | null {
  let i = start;
  const nameToken = tokens[i];
  if (!isIdentOrWord(nameToken)) return null;
  ctes.add(tokenName(nameToken));
  i += 1;
  if (tokens[i]?.value === '(') {
    const closeCols = matchCloseParen(tokens, i);
    if (closeCols === -1) return null;
    i = closeCols + 1;
  }
  if (tokens[i]?.kind !== 'word' || tokens[i]?.upper !== 'AS') return null;
  i += 1;
  if (tokens[i]?.kind === 'word' && tokens[i]?.upper === 'NOT') i += 1;
  if (tokens[i]?.kind === 'word' && tokens[i]?.upper === 'MATERIALIZED') i += 1;
  if (tokens[i]?.value !== '(') return null;
  const closeBody = matchCloseParen(tokens, i);
  if (closeBody === -1) return null;
  return closeBody + 1;
}

function collectCteNames(tokens: readonly SqlToken[]): Set<string> | null {
  const ctes = new Set<string>();
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token?.kind !== 'word' || token.upper !== 'WITH') continue;
    let cursor = i + 1;
    if (
      tokens[cursor]?.kind === 'word' &&
      tokens[cursor]?.upper === 'RECURSIVE'
    ) {
      cursor += 1;
    }
    while (cursor < tokens.length) {
      const next = parseSingleCte(tokens, cursor, ctes);
      if (next === null) return null;
      cursor = next;
      if (tokens[cursor]?.value === ',') {
        cursor += 1;
        continue;
      }
      break;
    }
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
  let j = start;
  const next = tokens[j];
  if (next === undefined) return j;
  if (next.kind === 'word' && next.upper === 'AS') {
    return isIdentOrWord(tokens[j + 1]) ? j + 2 : j;
  }
  if (isIdentOrWord(next) && !CLAUSE_KEYWORDS.has(next.upper)) {
    j += 1;
  }
  return j;
}

function readTableTarget(
  tokens: readonly SqlToken[],
  start: number,
  tables: Set<string>
): boolean {
  let j = start;
  if (tokens[j]?.kind === 'word' && tokens[j]?.upper === 'ONLY') j += 1;
  if (tokens[j]?.kind === 'word' && tokens[j]?.upper === 'LATERAL')
    return false;
  if (tokens[j]?.value === '(') return true;
  let tableToken = tokens[j];
  if (!isIdentOrWord(tableToken)) return false;
  j += 1;
  if (tokens[j]?.value === '(') return false;
  if (tokens[j]?.value === '.') {
    j += 1;
    tableToken = tokens[j];
    if (!isIdentOrWord(tableToken)) return false;
    j += 1;
    if (tokens[j]?.value === '(') return false;
  }
  tables.add(tokenName(tableToken));
  const afterAlias = skipOptionalAlias(tokens, j);
  if (tokens[afterAlias]?.value === ',') return false;
  return true;
}

function isTableKeywordAt(tokens: readonly SqlToken[], index: number): boolean {
  const token = tokens[index];
  if (token?.kind !== 'word') return false;
  if (token.upper === 'JOIN') return true;
  if (token.upper !== 'FROM') return false;
  const prev = tokens[index - 1];
  return !(prev?.kind === 'word' && prev.upper === 'DISTINCT');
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
