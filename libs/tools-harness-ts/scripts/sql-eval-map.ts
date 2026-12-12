import ts from 'typescript';
import { walkSyntax } from './bounded-walk';
import {
  bodyValue,
  bound,
  type Scope,
  type Steps,
  valueOf,
} from './sql-eval-base';
import { callbackAt, methodName } from './sql-syntax';
import { loopValues, SCALAR } from './sql-value';

const SQL_CALLS = new Set([
  'sql',
  'join',
  'bulk',
  'raw',
  'unsafe',
  'ident',
  'idents',
]);

export type Mapper = {
  readonly target: ts.Expression;
  readonly callback: ts.ArrowFunction | ts.FunctionExpression;
  readonly parameter: string;
};

export function mapperOf(node: ts.CallExpression): Mapper | null {
  const access = node.expression;
  if (methodName(node) !== 'map' || !ts.isPropertyAccessExpression(access))
    return null;
  const callback = callbackAt(node, 0);
  const name = callback?.parameters[0]?.name;
  if (callback === null || name === undefined || !ts.isIdentifier(name))
    return null;
  return { target: access.expression, callback, parameter: name.text };
}

export function buildsSql(node: ts.Node, templates: boolean): boolean {
  let found = false;
  walkSyntax(node, (child) => {
    const call =
      ts.isCallExpression(child) &&
      ts.isIdentifier(child.expression) &&
      SQL_CALLS.has(child.expression.text);
    const text = templates && ts.isTemplateLiteral(child);
    if (call || text || ts.isTaggedTemplateExpression(child)) found = true;
  });
  return found;
}

export function* representative(mapper: Mapper, scope: Scope): Steps {
  const samples = loopValues(yield* valueOf(mapper.target, scope));
  if (samples !== null) return null;
  const inner = bound(scope, mapper.parameter, SCALAR);
  const body = yield* bodyValue(mapper.callback.body, inner);
  if (body?.kind === 'bad') return body;
  if (body?.kind === 'sqls')
    return { kind: 'sqls', sqls: body.sqls.slice(0, 1) };
  if (body === null) return buildsSql(mapper.callback, false) ? null : SCALAR;
  if (body.kind === 'table' || body.kind === 'tables') return null;
  return SCALAR;
}
