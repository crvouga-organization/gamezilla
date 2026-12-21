import {
  isIdentToken,
  isWord,
  type SqlToken,
  skipWithHeader,
  type TokenizedSql,
  tokenizeReadSql,
} from './read-sql-tokens';

export type FastEntityRead = {
  readonly hasDeletedAtPredicate: boolean;
  readonly hasLimit: boolean;
};

const WHERE_CLAUSE_STOP: ReadonlySet<string> = new Set([
  'group',
  'having',
  'order',
  'limit',
  'offset',
  'fetch',
  'union',
  'intersect',
  'except',
  'window',
  'for',
]);

const SET_COMBINATORS: ReadonlySet<string> = new Set([
  'union',
  'intersect',
  'except',
]);

const FROM_CLAUSE_STOP: ReadonlySet<string> = new Set([
  'where',
  'join',
  'inner',
  'left',
  'right',
  'full',
  'cross',
  'natural',
  'on',
  'using',
  'group',
  'having',
  'order',
  'limit',
  'offset',
  'fetch',
  'union',
  'intersect',
  'except',
  'window',
  'for',
]);

const FROM_IN_FUNC_KEYWORDS: ReadonlySet<string> = new Set([
  'extract',
  'substring',
  'trim',
  'overlay',
]);

type OuterScanState = {
  hasDeletedAtPredicate: boolean;
  hasLimit: boolean;
  inFirstArm: boolean;
  inFirstArmWhere: boolean;
};

function stepTopLevelWord(word: string, state: OuterScanState): void {
  if (word === 'limit' || word === 'fetch') state.hasLimit = true;
  if (SET_COMBINATORS.has(word)) {
    state.inFirstArm = false;
    state.inFirstArmWhere = false;
    return;
  }
  if (state.inFirstArm && word === 'where') {
    state.inFirstArmWhere = true;
    return;
  }
  if (state.inFirstArmWhere && WHERE_CLAUSE_STOP.has(word)) {
    state.inFirstArmWhere = false;
  }
}

function stepOuterScan(tok: SqlToken, state: OuterScanState): void {
  if (tok.depth === 0 && tok.kind === 'word') {
    stepTopLevelWord(tok.lower, state);
  }
  if (
    state.inFirstArmWhere &&
    isIdentToken(tok) &&
    tok.lower === 'deleted_at'
  ) {
    state.hasDeletedAtPredicate = true;
  }
}

export function fastAnalyzeEntityRead(sqlText: string): FastEntityRead | null {
  const parsed = tokenizeReadSql(sqlText);
  if (parsed === null) return null;
  const { tokens } = parsed;
  const outerSelect = isWord(tokens[0], 'with') ? skipWithHeader(parsed, 1) : 0;
  if (outerSelect < 0 || !isWord(tokens[outerSelect], 'select')) return null;

  const state: OuterScanState = {
    hasDeletedAtPredicate: false,
    hasLimit: false,
    inFirstArm: true,
    inFirstArmWhere: false,
  };
  for (let i = outerSelect + 1; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok !== undefined) stepOuterScan(tok, state);
  }
  return {
    hasDeletedAtPredicate: state.hasDeletedAtPredicate,
    hasLimit: state.hasLimit,
  };
}

function isFromInsideFuncKeyword(
  parsed: TokenizedSql,
  fromIndex: number
): boolean {
  const parenIdx = parsed.enclosingParen[fromIndex];
  if (parenIdx === undefined || parenIdx <= 0) return false;
  const before = parsed.tokens[parenIdx - 1];
  return (
    before !== undefined &&
    before.kind === 'word' &&
    FROM_IN_FUNC_KEYWORDS.has(before.lower)
  );
}

function isBareAliasToken(tok: SqlToken): boolean {
  return (
    isIdentToken(tok) &&
    !(tok.kind === 'word' && FROM_CLAUSE_STOP.has(tok.lower))
  );
}

function skipOptionalColumnAliases(
  parsed: TokenizedSql,
  index: number
): number {
  if (parsed.tokens[index]?.kind !== 'lparen') return index;
  const close = parsed.closeParen[index];
  return close !== undefined && close >= 0 ? close + 1 : index;
}

function skipOptionalTableAlias(
  parsed: TokenizedSql,
  startIndex: number,
  clauseDepth: number
): number {
  const { tokens } = parsed;
  const tok = tokens[startIndex];
  if (tok === undefined || tok.depth < clauseDepth) return startIndex;
  if (isWord(tok, 'as')) {
    if (!isIdentToken(tokens[startIndex + 1])) return startIndex;
    return skipOptionalColumnAliases(parsed, startIndex + 2);
  }
  if (isBareAliasToken(tok)) {
    return skipOptionalColumnAliases(parsed, startIndex + 1);
  }
  return startIndex;
}

function readQualifiedTableName(
  tokens: readonly SqlToken[],
  startIndex: number
): { readonly name: string; readonly nextIndex: number } | null {
  const first = tokens[startIndex];
  if (!isIdentToken(first) || tokens[startIndex + 1]?.kind === 'lparen') {
    return null;
  }
  if (tokens[startIndex + 1]?.kind !== 'dot') {
    return { name: first.raw, nextIndex: startIndex + 1 };
  }
  const second = tokens[startIndex + 2];
  if (!isIdentToken(second) || tokens[startIndex + 3]?.kind === 'lparen') {
    return null;
  }
  return { name: second.raw, nextIndex: startIndex + 3 };
}

function readTableFactor(
  parsed: TokenizedSql,
  startIndex: number,
  clauseDepth: number,
  tables: Set<string>
): number {
  const { tokens, closeParen } = parsed;
  const i =
    isWord(tokens[startIndex], 'lateral') || isWord(tokens[startIndex], 'only')
      ? startIndex + 1
      : startIndex;
  const tok = tokens[i];
  if (tok === undefined) return -1;
  if (tok.kind === 'lparen') {
    const close = closeParen[i];
    return close === undefined || close < 0
      ? -1
      : skipOptionalTableAlias(parsed, close + 1, clauseDepth);
  }
  const table = readQualifiedTableName(tokens, i);
  if (table === null) return -1;
  tables.add(table.name);
  return skipOptionalTableAlias(parsed, table.nextIndex, clauseDepth);
}

function collectFromList(
  parsed: TokenizedSql,
  fromIndex: number,
  clauseDepth: number,
  tables: Set<string>
): boolean {
  const { tokens } = parsed;
  let next = readTableFactor(parsed, fromIndex + 1, clauseDepth, tables);
  if (next < 0) return false;
  for (let commaCount = 0; commaCount < tokens.length; commaCount += 1) {
    const sep = tokens[next];
    if (
      sep === undefined ||
      sep.depth !== clauseDepth ||
      sep.kind !== 'comma'
    ) {
      return true;
    }
    next = readTableFactor(parsed, next + 1, clauseDepth, tables);
    if (next < 0) return false;
  }
  return true;
}

function inspectSourceToken(
  parsed: TokenizedSql,
  index: number,
  cteNames: Set<string>,
  rawTables: Set<string>
): boolean {
  const tok = parsed.tokens[index];
  if (tok === undefined || tok.kind !== 'word') return true;
  if (tok.lower === 'with') {
    return skipWithHeader(parsed, index + 1, cteNames) >= 0;
  }
  if (tok.lower === 'join') {
    return readTableFactor(parsed, index + 1, tok.depth, rawTables) >= 0;
  }
  if (tok.lower === 'from' && !isFromInsideFuncKeyword(parsed, index)) {
    return collectFromList(parsed, index, tok.depth, rawTables);
  }
  return true;
}

export function fastInferResultSources(
  sqlText: string
): readonly string[] | null {
  const parsed = tokenizeReadSql(sqlText);
  if (parsed === null) return null;
  const cteNames = new Set<string>();
  const rawTables = new Set<string>();
  for (let i = 0; i < parsed.tokens.length; i += 1) {
    if (!inspectSourceToken(parsed, i, cteNames, rawTables)) return null;
  }
  const resolved: string[] = [];
  for (const name of rawTables) {
    if (!cteNames.has(name.toLowerCase())) resolved.push(name);
  }
  return resolved.sort();
}
