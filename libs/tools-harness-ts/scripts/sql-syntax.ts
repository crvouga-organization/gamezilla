import ts from 'typescript';
import { boundedTreeWalk, syntaxChildren } from './bounded-walk';

export type Callback = ts.ArrowFunction | ts.FunctionExpression;

export function callbackAt(
  call: ts.CallExpression,
  index: number
): Callback | null {
  const argument = call.arguments[index];
  if (argument === undefined) return null;
  if (ts.isArrowFunction(argument) || ts.isFunctionExpression(argument))
    return argument;
  return null;
}

export function methodName(call: ts.CallExpression): string | null {
  return ts.isPropertyAccessExpression(call.expression)
    ? call.expression.name.text
    : null;
}

export function bodyNodes(body: ts.Node): readonly ts.Node[] {
  const found: ts.Node[] = [];
  boundedTreeWalk<ts.Node>(
    [body],
    (node) => (ts.isFunctionLike(node) ? [] : syntaxChildren(node)),
    (node) => found.push(node)
  );
  return found;
}

export function returnedExpressions(
  body: ts.ConciseBody
): readonly ts.Expression[] {
  if (!ts.isBlock(body)) return [body];
  return bodyNodes(body).flatMap((node) =>
    ts.isReturnStatement(node) && node.expression !== undefined
      ? [node.expression]
      : []
  );
}
