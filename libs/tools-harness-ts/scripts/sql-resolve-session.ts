import ts from 'typescript';
import type {
  DiscoverInput,
  FileFacts,
  InlinableFn,
  SqlIssue,
  SqlStatement,
} from './sql-resolve-types';
import { STEP_LIMIT } from './sql-resolve-types';

export type Session = {
  readonly texts: Map<string, string>;
  readonly facts: Map<string, FileFacts>;
  readonly loading: Set<string>;
  readonly statements: SqlStatement[];
  readonly issues: SqlIssue[];
  readonly fnsByFile: Map<string, Map<string, InlinableFn>>;
  readonly fnsByName: Map<string, InlinableFn[]>;
  readonly returnsSql: WeakMap<InlinableFn, boolean>;
  readonly inlineStack: Set<string>;
  inlinePath: string;
  readonly input: DiscoverInput;
};

export function createSession(input: DiscoverInput): Session {
  const texts = new Map<string, string>();
  for (const source of input.sources) texts.set(source.path, source.text);
  return {
    texts,
    facts: new Map(),
    loading: new Set(),
    statements: [],
    issues: [],
    fnsByFile: new Map(),
    fnsByName: new Map(),
    returnsSql: new WeakMap(),
    inlineStack: new Set(),
    inlinePath: '',
    input,
  };
}

export function readFile(session: Session, path: string): string | null {
  return session.texts.get(path) ?? session.input.read(path);
}

export function lineOf(source: ts.SourceFile, node: ts.Node): number {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

export function makeIssue(
  at: {
    readonly path: string;
    readonly source: ts.SourceFile;
    readonly node: ts.Node;
  },
  rule: string,
  detail: string
): SqlIssue {
  return {
    path: at.path,
    line: lineOf(at.source, at.node),
    rule,
    detail,
  };
}

export function normalize(path: string): string {
  const parts: string[] = [];
  for (const part of path.split('/')) pushPath(parts, part);
  return parts.join('/');
}

function pushPath(parts: string[], part: string): void {
  if (part === '' || part === '.') return;
  if (part === '..') parts.pop();
  else parts.push(part);
}

export function unwrap(expr: ts.Expression): ts.Expression {
  let current = expr;
  for (let steps = 0; steps < 256; steps += 1) {
    const inner = peeled(current);
    if (inner === null) return current;
    current = inner;
  }
  return current;
}

function peeled(current: ts.Expression): ts.Expression | null {
  if (isWrapped(current)) return current.expression;
  if (ts.isNonNullExpression(current)) return current.expression;
  return null;
}

function isWrapped(
  node: ts.Expression
): node is
  | ts.ParenthesizedExpression
  | ts.AsExpression
  | ts.SatisfiesExpression {
  return (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  );
}

export function childNodes(node: ts.Node): ts.Node[] {
  const children: ts.Node[] = [];
  ts.forEachChild(node, (child) => {
    children.push(child);
  });
  return children;
}

export function pushChildrenReverse(pending: ts.Node[], node: ts.Node): void {
  const children = childNodes(node);
  for (let index = children.length - 1; index >= 0; index -= 1) {
    const child = children[index];
    if (child !== undefined) pending.push(child);
  }
}

export function returnExpressions(body: ts.Node): ts.Expression[] | null {
  const found: ts.Expression[] = [];
  const pending: ts.Node[] = [body];
  for (let steps = 0; steps < STEP_LIMIT; steps += 1) {
    if (pending.length === 0) return found;
    const node = pending.pop();
    if (node === undefined) return found;
    if (ts.isReturnStatement(node) && node.expression !== undefined)
      found.push(node.expression);
    pushChildrenReverse(pending, node);
  }
  return pending.length === 0 ? found : null;
}
