import ts from 'typescript';
import { distinct } from './sql-alternatives';
import { type Scope, type Steps, valueOf } from './sql-eval-base';
import { isMutated } from './sql-lexical';
import { bodyNodes } from './sql-syntax';
import { isScalar, literalsOf, SCALAR, type Value } from './sql-value';

function combinedSql(found: readonly (Value | null)[]): Value | null {
  const sqls = found.flatMap((value) =>
    value?.kind === 'sqls' ? value.sqls : []
  );
  const every = found.every((value) => value?.kind === 'sqls');
  return every ? { kind: 'sqls', sqls: distinct(sqls) } : null;
}

function combinedScalar(known: readonly Value[]): Value | null {
  if (!known.every(isScalar)) return known[0] ?? null;
  const literals = known.map(literalsOf);
  if (literals.includes(null)) return SCALAR;
  const values = [...new Set(literals.flatMap((items) => items ?? []))];
  const [only] = values;
  return values.length === 1 && only !== undefined
    ? { kind: 'literal', value: only }
    : { kind: 'literals', values };
}

function combined(found: readonly (Value | null)[]): Value | null {
  const failed = found.find((value) => value?.kind === 'bad');
  if (failed !== undefined) return failed;
  const known = found.flatMap((value) => value ?? []);
  if (known.length === 0) return null;
  return known.some((value) => value.kind === 'sqls')
    ? combinedSql(found)
    : combinedScalar(known);
}

function* declare(node: ts.VariableDeclaration, scope: Scope): Steps {
  const { name, initializer } = node;
  if (!ts.isIdentifier(name) || initializer === undefined) return null;
  const value = isMutated(node) ? null : yield* valueOf(initializer, scope);
  if (value === null) scope.env.delete(name.text);
  else scope.env.set(name.text, value);
  return null;
}

export function* returnsSteps(body: ts.ConciseBody, scope: Scope): Steps {
  if (!ts.isBlock(body)) return yield* valueOf(body, scope);
  const local = { ...scope, env: new Map(scope.env) };
  const found: (Value | null)[] = [];
  for (const node of bodyNodes(body)) {
    if (ts.isVariableDeclaration(node)) yield* declare(node, local);
    if (ts.isReturnStatement(node) && node.expression !== undefined)
      found.push(yield* valueOf(node.expression, local));
  }
  return combined(found);
}
