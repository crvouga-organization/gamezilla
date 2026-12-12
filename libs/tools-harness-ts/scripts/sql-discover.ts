import ts from 'typescript';
import { boundedTreeWalk, syntaxChildren, unwindBounded } from './bounded-walk';
import { callIssues, issueAt, type SqlIssue } from './sql-discover-rules';
import { resolveValue } from './sql-eval';
import type { Scope } from './sql-eval-base';
import { builtinOf } from './sql-eval-calls';
import { mapperOf } from './sql-eval-map';
import { isPrimitiveArrayType } from './sql-lexical';
import { chunkRunner } from './sql-shapes';
import { callbackAt, methodName } from './sql-syntax';
import { isScalar, loopValues, MIXED, SCALAR } from './sql-value';

export type Candidate = {
  readonly node: ts.TaggedTemplateExpression;
  readonly origins: readonly ts.Node[];
  readonly sql: string;
};

export type Sink = {
  readonly candidates: Candidate[];
  readonly issues: SqlIssue[];
};

type Frame = { readonly node: ts.Node; readonly scope: Scope };

const STATEMENT = /^(?:select|insert|update|delete|with)\b/i;

function nestedInSql(node: ts.Node, scope: Scope): boolean {
  let nested = false;
  unwindBounded<ts.Node>(node, (current) => {
    const parent = current.parent;
    if (nested || ts.isSourceFile(current)) return undefined;
    nested =
      ts.isTaggedTemplateExpression(parent) &&
      builtinOf(parent.tag, scope.env) === 'sql';
    return parent;
  });
  return nested;
}

function reported(rule: string, engine: boolean): boolean {
  if (rule === 'sql-raw' || rule === 'sql-unsafe') return false;
  if (!engine) return true;
  return rule !== 'sql-opaque-fragment' && rule !== 'sql-dynamic-ident';
}

function unguarded(node: ts.Node, scope: Scope): SqlIssue[] {
  if (scope.engine) return [];
  return [issueAt(node, { rule: 'sql-opaque-fragment', detail: MIXED })];
}

function collectStatement(
  node: ts.TaggedTemplateExpression,
  scope: Scope,
  sink: Sink
): void {
  const value = resolveValue(node, scope);
  if (value?.kind === 'bad' && reported(value.rule, scope.engine))
    sink.issues.push(issueAt(node, { rule: value.rule, detail: value.detail }));
  if (value?.kind !== 'sqls') return;
  for (const alternative of value.sqls) {
    const sql = alternative.sql.trim();
    if (!STATEMENT.test(sql)) continue;
    if (alternative.missing === true)
      sink.issues.push(...unguarded(node, scope));
    else sink.candidates.push({ node, origins: alternative.origins, sql });
  }
}

function visitTemplate(node: ts.Node, scope: Scope, sink: Sink): void {
  if (!ts.isTaggedTemplateExpression(node)) return;
  const tagged = builtinOf(node.tag, scope.env) === 'sql';
  if (tagged) {
    if (!nestedInSql(node, scope)) collectStatement(node, scope, sink);
    return;
  }
  if (!ts.isIdentifier(node.tag) || node.tag.text !== 'sql') return;
  sink.issues.push(
    issueAt(node.tag, {
      rule: 'sql-unresolved-tag',
      detail:
        'sql tag does not resolve to @pkgs/sql-root-shared-ts/sql. Import that symbol so the statement is checked.',
    })
  );
}

function declare(node: ts.Node, scope: Scope): void {
  if (!ts.isVariableDeclaration(node)) return;
  const { name, initializer, type } = node;
  if (!ts.isIdentifier(name) || initializer === undefined) return;
  const value =
    resolveValue(initializer, scope) ??
    (isPrimitiveArrayType(type) ? SCALAR : null);
  if (value === null) scope.env.delete(name.text);
  else scope.env.set(name.text, value);
}

function functionFrames({ node, scope }: Frame): Frame[] | null {
  if (!ts.isFunctionLike(node) || !('body' in node)) return null;
  const { body } = node;
  if (body === undefined) return null;
  const env = new Map(scope.env);
  for (const parameter of node.parameters) {
    if (!ts.isIdentifier(parameter.name)) continue;
    if (isPrimitiveArrayType(parameter.type))
      env.set(parameter.name.text, SCALAR);
    else env.delete(parameter.name.text);
  }
  return [{ node: body, scope: { ...scope, env } }];
}

function scalarItems(
  items: ts.Expression,
  declared: ts.TypeNode | undefined,
  scope: Scope
): boolean {
  const value = resolveValue(items, scope);
  if (value !== null && isScalar(value)) return true;
  return isPrimitiveArrayType(declared) || scope.host.types.isScalarList(items);
}

function chunkFrames({ node, scope }: Frame): Frame[] | null {
  if (!ts.isCallExpression(node) || !chunkRunner(node)) return null;
  const [items] = node.arguments;
  const callback = callbackAt(node, 2);
  const name = callback?.parameters[0]?.name;
  if (items === undefined || callback === null) return null;
  if (name === undefined || !ts.isIdentifier(name)) return null;
  if (!scalarItems(items, callback.parameters[0]?.type, scope)) return null;
  const env = new Map(scope.env);
  env.set(name.text, SCALAR);
  return [
    { node: items, scope },
    { node: callback.body, scope: { ...scope, env } },
  ];
}

function looped(
  iterable: ts.Expression,
  name: string,
  body: ts.Node,
  scope: Scope
): Frame[] | null {
  const values = loopValues(resolveValue(iterable, scope));
  if (values === null) return null;
  const loops = new Map(scope.loops);
  loops.set(name, values);
  return [
    { node: iterable, scope },
    { node: body, scope: { ...scope, loops } },
  ];
}

function forOfFrames({ node, scope }: Frame): Frame[] | null {
  if (!ts.isForOfStatement(node)) return null;
  if (!ts.isVariableDeclarationList(node.initializer)) return null;
  const name = node.initializer.declarations[0]?.name;
  if (name === undefined || !ts.isIdentifier(name)) return null;
  return looped(node.expression, name.text, node.statement, scope);
}

function perTableFrames({ node, scope }: Frame): Frame[] | null {
  if (!ts.isCallExpression(node)) return null;
  const perTable =
    methodName(node) === 'mapSqlPerTable' ||
    (ts.isIdentifier(node.expression) &&
      node.expression.text === 'mapSqlPerTable');
  if (perTable) {
    const [iterable] = node.arguments;
    const callback = callbackAt(node, 1);
    const name = callback?.parameters[0]?.name;
    if (iterable === undefined || callback === null) return null;
    if (name === undefined || !ts.isIdentifier(name)) return null;
    return looped(iterable, name.text, callback.body, scope);
  }
  const mapper = mapperOf(node);
  if (mapper === null) return null;
  const { target, parameter, callback } = mapper;
  return looped(target, parameter, callback.body, scope);
}

function childFrames(frame: Frame): readonly Frame[] {
  return (
    functionFrames(frame) ??
    chunkFrames(frame) ??
    forOfFrames(frame) ??
    perTableFrames(frame) ??
    syntaxChildren(frame.node).map((node) => ({ node, scope: frame.scope }))
  );
}

export function discoverModule(
  source: ts.SourceFile,
  scope: Scope,
  sink: Sink
): void {
  boundedTreeWalk<Frame>(
    [{ node: source, scope }],
    childFrames,
    ({ node, scope: local }) => {
      declare(node, local);
      sink.issues.push(...callIssues(node, local));
      visitTemplate(node, local, sink);
    }
  );
}
