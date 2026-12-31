import { present } from '@platform/assert-shared/present';

type ScanMode =
  | { readonly kind: 'normal' }
  | { readonly kind: 'single-quote'; readonly escaped: boolean }
  | { readonly kind: 'double-quote' }
  | { readonly kind: 'backtick' }
  | { readonly kind: 'line-comment' }
  | { readonly kind: 'block-comment'; readonly depth: number }
  | { readonly kind: 'dollar'; readonly tag: string };

type Scanner = {
  statements: string[];
  current: string;
  mode: ScanMode;
  cursor: number;
};

const DOLLAR_OPEN = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/;

function flush(scanner: Scanner): void {
  const trimmed = scanner.current.trim();
  if (trimmed !== '') scanner.statements.push(trimmed);
  scanner.current = '';
}

function append(scanner: Scanner, text: string): void {
  scanner.current += text;
}

function charAt(contents: string, index: number): string {
  return present(contents[index], 'contents[index]');
}

function nextChar(contents: string, index: number): string {
  return contents[index + 1] ?? '';
}

function stepSingleQuote(scanner: Scanner, contents: string): void {
  const ch = charAt(contents, scanner.cursor);
  append(scanner, ch);
  const mode = scanner.mode;
  if (mode.kind !== 'single-quote') return;
  if (mode.escaped && ch === '\\') {
    const next = nextChar(contents, scanner.cursor);
    if (next !== '') {
      append(scanner, next);
      scanner.cursor += 1;
    }
    return;
  }
  if (ch === "'") {
    if (nextChar(contents, scanner.cursor) === "'") {
      append(scanner, "'");
      scanner.cursor += 1;
      return;
    }
    scanner.mode = { kind: 'normal' };
  }
}

function stepDoubleQuote(scanner: Scanner, contents: string): void {
  const ch = charAt(contents, scanner.cursor);
  append(scanner, ch);
  if (ch === '"') {
    if (nextChar(contents, scanner.cursor) === '"') {
      append(scanner, '"');
      scanner.cursor += 1;
      return;
    }
    scanner.mode = { kind: 'normal' };
  }
}

function stepDollar(scanner: Scanner, contents: string): void {
  const mode = scanner.mode;
  if (mode.kind !== 'dollar') return;
  if (contents.startsWith(mode.tag, scanner.cursor)) {
    append(scanner, mode.tag);
    scanner.cursor += mode.tag.length - 1;
    scanner.mode = { kind: 'normal' };
    return;
  }
  append(scanner, charAt(contents, scanner.cursor));
}

function stepComment(scanner: Scanner, contents: string): void {
  const mode = scanner.mode;
  const ch = charAt(contents, scanner.cursor);
  if (mode.kind === 'line-comment') {
    if (ch === '\n') {
      scanner.mode = { kind: 'normal' };
      append(scanner, ch);
    }
    return;
  }
  if (mode.kind !== 'block-comment') return;
  if (ch === '/' && nextChar(contents, scanner.cursor) === '*') {
    scanner.mode = { kind: 'block-comment', depth: mode.depth + 1 };
    scanner.cursor += 1;
    return;
  }
  if (ch === '*' && nextChar(contents, scanner.cursor) === '/') {
    const depth: number = mode.depth - 1;
    scanner.mode =
      depth === 0 ? { kind: 'normal' } : { kind: 'block-comment', depth };
    scanner.cursor += 1;
  }
}

function stepNormal(scanner: Scanner, contents: string): void {
  const ch = charAt(contents, scanner.cursor);
  const next = nextChar(contents, scanner.cursor);
  if (ch === '-' && next === '-') {
    scanner.mode = { kind: 'line-comment' };
    scanner.cursor += 1;
    return;
  }
  if (ch === '/' && next === '*') {
    scanner.mode = { kind: 'block-comment', depth: 1 };
    scanner.cursor += 1;
    return;
  }
  if (ch === "'") {
    scanner.mode = {
      kind: 'single-quote',
      escaped:
        contents[scanner.cursor - 1] === 'E' ||
        contents[scanner.cursor - 1] === 'e',
    };
    append(scanner, ch);
    return;
  }
  if (ch === '"') {
    scanner.mode = { kind: 'double-quote' };
    append(scanner, ch);
    return;
  }
  if (ch === '`') {
    scanner.mode = { kind: 'backtick' };
    append(scanner, ch);
    return;
  }
  if (ch === '$') {
    const open = DOLLAR_OPEN.exec(contents.slice(scanner.cursor));
    if (open !== null) {
      scanner.mode = { kind: 'dollar', tag: open[0] };
      append(scanner, open[0]);
      scanner.cursor += open[0].length - 1;
      return;
    }
  }
  if (ch === ';') {
    flush(scanner);
    return;
  }
  append(scanner, ch);
}

function step(scanner: Scanner, contents: string): void {
  switch (scanner.mode.kind) {
    case 'normal':
      stepNormal(scanner, contents);
      break;
    case 'single-quote':
      stepSingleQuote(scanner, contents);
      break;
    case 'double-quote':
      stepDoubleQuote(scanner, contents);
      break;
    case 'backtick': {
      append(scanner, charAt(contents, scanner.cursor));
      if (charAt(contents, scanner.cursor) === '`')
        scanner.mode = { kind: 'normal' };
      break;
    }
    case 'line-comment':
    case 'block-comment':
      stepComment(scanner, contents);
      break;
    case 'dollar':
      stepDollar(scanner, contents);
      break;
  }
}

export function splitSqlStatements(contents: string): readonly string[] {
  const scanner: Scanner = {
    statements: [],
    current: '',
    mode: { kind: 'normal' },
    cursor: 0,
  };
  for (let stepCount = 0; stepCount < contents.length; stepCount++) {
    if (scanner.cursor >= contents.length) break;
    step(scanner, contents);
    scanner.cursor += 1;
  }
  flush(scanner);
  return scanner.statements;
}

export function stripSqlComments(statement: string): string {
  const kept = splitSqlStatements(
    statement.endsWith(';') ? statement : `${statement};`
  );
  return kept[0] ?? '';
}
