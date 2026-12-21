export type TokenKind =
  | 'word'
  | 'quoted_ident'
  | 'string'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'dot'
  | 'star'
  | 'other';

export type SqlToken = {
  readonly kind: TokenKind;
  readonly raw: string;
  readonly lower: string;
  readonly depth: number;
};

export type TokenizedSql = {
  readonly tokens: readonly SqlToken[];
  readonly closeParen: readonly number[];
  readonly enclosingParen: readonly number[];
};

const FORBIDDEN_READ_KEYWORDS: ReadonlySet<string> = new Set([
  'insert',
  'update',
  'delete',
  'merge',
  'replace',
  'create',
  'drop',
  'alter',
  'truncate',
  'grant',
  'revoke',
  'copy',
  'call',
  'do',
  'lock',
  'into',
  'set',
  'values',
  'pragma',
  'attach',
  'detach',
  'vacuum',
  'reindex',
  'analyze',
  'explain',
]);

const PUNCT_KIND: Readonly<Record<string, TokenKind>> = {
  ',': 'comma',
  '.': 'dot',
  '*': 'star',
};

function isWordStart(code: number): boolean {
  return (
    (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95
  );
}

function isWordPart(code: number): boolean {
  return isWordStart(code) || (code >= 48 && code <= 57);
}

function isWhitespace(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 12;
}

function scanQuoted(
  text: string,
  start: number,
  quoteChar: string
): { readonly value: string; readonly next: number } | null {
  let out = '';
  let skipNext = false;
  for (let i = start + 1; i < text.length; i += 1) {
    if (skipNext) {
      skipNext = false;
      continue;
    }
    const ch = text[i];
    if (ch !== quoteChar) {
      out += ch ?? '';
      continue;
    }
    if (text[i + 1] === quoteChar) {
      out += quoteChar;
      skipNext = true;
      continue;
    }
    return { value: out, next: i + 1 };
  }
  return null;
}

function scanWordEnd(text: string, start: number): number {
  for (let i = start + 1; i < text.length; i += 1) {
    if (!isWordPart(text.charCodeAt(i))) return i;
  }
  return text.length;
}

function isTrailingSemicolonOnly(text: string, semiIndex: number): boolean {
  for (let i = semiIndex + 1; i < text.length; i += 1) {
    if (!isWhitespace(text.charCodeAt(i))) return false;
  }
  return true;
}

function isDisallowedLead(text: string, index: number): boolean {
  const ch = text[index];
  if (ch === '`') return true;
  if (ch === '-' && text[index + 1] === '-') return true;
  if (ch === '/' && text[index + 1] === '*') return true;
  if (ch !== '$') return false;
  const next = text.charCodeAt(index + 1);
  return !Number.isNaN(next) && (next === 36 || isWordStart(next));
}

type TokenAccumulator = {
  readonly tokens: SqlToken[];
  readonly closeParen: number[];
  readonly enclosingParen: number[];
  readonly openStack: number[];
};

function currentParent(acc: TokenAccumulator): number {
  return acc.openStack.length > 0
    ? (acc.openStack[acc.openStack.length - 1] ?? -1)
    : -1;
}

function pushToken(
  acc: TokenAccumulator,
  token: SqlToken,
  parent: number
): number {
  const idx = acc.tokens.length;
  acc.tokens.push(token);
  acc.closeParen.push(-1);
  acc.enclosingParen.push(parent);
  return idx;
}

function scanQuotedToken(
  text: string,
  index: number,
  quoteChar: "'" | '"',
  acc: TokenAccumulator
): number | null {
  const scanned = scanQuoted(text, index, quoteChar);
  if (scanned === null) return null;
  const isIdent = quoteChar === '"';
  pushToken(
    acc,
    {
      kind: isIdent ? 'quoted_ident' : 'string',
      raw: scanned.value,
      lower: isIdent ? scanned.value.toLowerCase() : '',
      depth: acc.openStack.length,
    },
    currentParent(acc)
  );
  return scanned.next;
}

function scanParenToken(ch: '(' | ')', acc: TokenAccumulator): boolean {
  if (ch === '(') {
    const idx = pushToken(
      acc,
      { kind: 'lparen', raw: '(', lower: '(', depth: acc.openStack.length },
      currentParent(acc)
    );
    acc.openStack.push(idx);
    return true;
  }
  const openIdx = acc.openStack.pop();
  if (openIdx === undefined) return false;
  const idx = pushToken(
    acc,
    { kind: 'rparen', raw: ')', lower: ')', depth: acc.openStack.length },
    currentParent(acc)
  );
  acc.closeParen[openIdx] = idx;
  return true;
}

function scanWordToken(
  text: string,
  index: number,
  acc: TokenAccumulator
): number | null {
  const end = scanWordEnd(text, index);
  const raw = text.slice(index, end);
  const lower = raw.toLowerCase();
  if (FORBIDDEN_READ_KEYWORDS.has(lower)) return null;
  pushToken(
    acc,
    { kind: 'word', raw, lower, depth: acc.openStack.length },
    currentParent(acc)
  );
  return end;
}

function scanPunctOrOther(
  text: string,
  index: number,
  ch: string,
  acc: TokenAccumulator
): number | null {
  const punct = PUNCT_KIND[ch];
  if (punct !== undefined) {
    pushToken(
      acc,
      { kind: punct, raw: ch, lower: ch, depth: acc.openStack.length },
      currentParent(acc)
    );
    return index + 1;
  }
  if (isWordStart(text.charCodeAt(index))) {
    return scanWordToken(text, index, acc);
  }
  pushToken(
    acc,
    { kind: 'other', raw: ch, lower: '', depth: acc.openStack.length },
    currentParent(acc)
  );
  return index + 1;
}

function scanNextToken(
  text: string,
  index: number,
  acc: TokenAccumulator
): number | null {
  const ch = text[index] ?? '';
  if (ch === "'" || ch === '"') return scanQuotedToken(text, index, ch, acc);
  if (ch === '(' || ch === ')') {
    return scanParenToken(ch, acc) ? index + 1 : null;
  }
  return scanPunctOrOther(text, index, ch, acc);
}

export function isIdentToken(token: SqlToken | undefined): token is SqlToken {
  return (
    token !== undefined &&
    (token.kind === 'word' || token.kind === 'quoted_ident')
  );
}

export function isWord(token: SqlToken | undefined, keyword: string): boolean {
  return (
    token !== undefined && token.kind === 'word' && token.lower === keyword
  );
}

function isValidReadHead(acc: TokenAccumulator): boolean {
  if (acc.openStack.length !== 0) return false;
  const head = acc.tokens[0];
  return isWord(head, 'select') || isWord(head, 'with');
}

export function tokenizeReadSql(text: string): TokenizedSql | null {
  const acc: TokenAccumulator = {
    tokens: [],
    closeParen: [],
    enclosingParen: [],
    openStack: [],
  };
  let i = 0;
  for (let step = 0; step < text.length; step += 1) {
    if (i >= text.length) break;
    if (isWhitespace(text.charCodeAt(i))) {
      i += 1;
      continue;
    }
    if (isDisallowedLead(text, i)) return null;
    if (text[i] === ';') {
      if (!isTrailingSemicolonOnly(text, i)) return null;
      break;
    }
    const next = scanNextToken(text, i, acc);
    if (next === null) return null;
    i = next;
  }
  if (!isValidReadHead(acc)) return null;
  return {
    tokens: acc.tokens,
    closeParen: acc.closeParen,
    enclosingParen: acc.enclosingParen,
  };
}

function skipOptionalMaterialized(
  tokens: readonly SqlToken[],
  index: number
): number {
  if (
    isWord(tokens[index], 'not') &&
    isWord(tokens[index + 1], 'materialized')
  ) {
    return index + 2;
  }
  return isWord(tokens[index], 'materialized') ? index + 1 : index;
}

function skipSingleCte(
  parsed: TokenizedSql,
  startIndex: number,
  cteNames?: Set<string>
): number {
  const { tokens, closeParen } = parsed;
  let i = startIndex;
  const nameToken = tokens[i];
  if (!isIdentToken(nameToken)) return -1;
  cteNames?.add(nameToken.lower);
  i += 1;
  if (tokens[i]?.kind === 'lparen') {
    const close = closeParen[i];
    if (close === undefined || close < 0) return -1;
    i = close + 1;
  }
  if (!isWord(tokens[i], 'as')) return -1;
  i = skipOptionalMaterialized(tokens, i + 1);
  if (tokens[i]?.kind !== 'lparen') return -1;
  const bodyClose = closeParen[i];
  return bodyClose === undefined || bodyClose < 0 ? -1 : bodyClose + 1;
}

export function skipWithHeader(
  parsed: TokenizedSql,
  startIndex: number,
  cteNames?: Set<string>
): number {
  const { tokens } = parsed;
  let i = isWord(tokens[startIndex], 'recursive') ? startIndex + 1 : startIndex;
  for (let count = 0; count < tokens.length; count += 1) {
    i = skipSingleCte(parsed, i, cteNames);
    if (i < 0) return -1;
    if (tokens[i]?.kind !== 'comma') return i;
    i += 1;
  }
  return -1;
}
