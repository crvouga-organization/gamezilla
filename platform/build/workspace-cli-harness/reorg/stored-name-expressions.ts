import ts from 'typescript';
import { walkSyntaxTree } from '../scripts/source-imports';

export type Constants = ReadonlyMap<string, string>;

const MAX_WRAPPERS = 32;
const NAME_WRAPPERS = new Set(['asKeyword', 'releaseKvKey']);

function propertyName(name: ts.PropertyName): string | null {
  return ts.isIdentifier(name) ||
    ts.isStringLiteral(name) ||
    ts.isNumericLiteral(name)
    ? name.text
    : null;
}

export function unwrap(expression: ts.Expression): ts.Expression {
  let current = expression;
  for (let depth = 0; depth < MAX_WRAPPERS; depth++) {
    if (
      !ts.isAsExpression(current) &&
      !ts.isSatisfiesExpression(current) &&
      !ts.isParenthesizedExpression(current)
    )
      return current;
    current = current.expression;
  }
  return current;
}

export type Entry = readonly [name: string, value: ts.Expression];

export function objectEntries(
  expression: ts.Expression | null
): readonly Entry[] {
  const object = expression === null ? null : unwrap(expression);
  if (object === null || !ts.isObjectLiteralExpression(object)) return [];
  return object.properties.flatMap((property) => {
    if (!ts.isPropertyAssignment(property)) return [];
    const name = propertyName(property.name);
    return name === null ? [] : [[name, property.initializer]];
  });
}

export function property(
  object: ts.Expression,
  key: string
): ts.Expression | null {
  return objectEntries(object).find(([name]) => name === key)?.[1] ?? null;
}

function wrappedName(expression: ts.Expression): ts.Expression | null {
  if (!ts.isCallExpression(expression)) return null;
  const callee = expression.expression;
  return ts.isIdentifier(callee) && NAME_WRAPPERS.has(callee.text)
    ? (expression.arguments[0] ?? null)
    : null;
}

export function resolveString(
  raw: ts.Expression | null,
  constants: Constants
): string | null {
  let current = raw;
  for (let depth = 0; depth < MAX_WRAPPERS && current !== null; depth++) {
    const expression = unwrap(current);
    if (ts.isStringLiteralLike(expression)) return expression.text;
    if (ts.isIdentifier(expression))
      return constants.get(expression.text) ?? null;
    current = wrappedName(expression);
  }
  return null;
}

export function resolvePattern(
  raw: ts.Expression | null,
  constants: Constants
): string | null {
  const simple = resolveString(raw, constants);
  if (simple !== null || raw === null) return simple;
  const expression = unwrap(raw);
  if (!ts.isTemplateExpression(expression)) return null;
  const spans = expression.templateSpans.map(
    (span) =>
      (resolveString(span.expression, constants) ?? '*') + span.literal.text
  );
  return expression.head.text + spans.join('');
}

export function collectConstants(source: ts.SourceFile): Constants {
  const constants = new Map<string, string>();
  walkSyntaxTree(source, (node) => {
    if (!ts.isVariableDeclaration(node) || !ts.isIdentifier(node.name)) return;
    const value = resolveString(node.initializer ?? null, constants);
    if (value !== null) constants.set(node.name.text, value);
  });
  return constants;
}
