import ts from 'typescript';
import type { Resolved } from './sql-resolve-types';
import { LIST_FAN_LIMIT } from './sql-resolve-types';
import { isParameter } from './sql-resolve-value';

export function combineParts(
  parts: readonly (readonly string[])[],
  separator: string,
  prefix: string,
  suffix: string
): readonly string[] | null {
  let acc = [prefix];
  for (let index = 0; index < parts.length; index += 1) {
    const alts = parts[index] ?? ['?'];
    const glue = index === 0 ? '' : separator;
    const next: string[] = [];
    if (!fanInto(acc, alts, glue, next)) return null;
    acc = next;
  }
  return acc.map((sql) => `${sql}${suffix}`);
}

function fanInto(
  acc: readonly string[],
  alts: readonly string[],
  glue: string,
  next: string[]
): boolean {
  for (const head of acc) {
    for (const alt of alts) {
      next.push(`${head}${glue}${alt}`);
      if (next.length > LIST_FAN_LIMIT) return false;
    }
  }
  return true;
}

export function asPieces(
  resolved: Resolved | null
): readonly string[] | Resolved {
  if (resolved?.kind === 'bad') return resolved;
  if (resolved?.kind === 'sqls') return resolved.sqls;
  return ['?'];
}

export function piecesFromResolved(
  resolved: Resolved | null
): readonly (readonly string[])[] | Resolved | null {
  if (resolved === null) return null;
  if (resolved.kind === 'bad') return resolved;
  if (resolved.kind === 'sqls') return [resolved.sqls];
  if (isParameter(resolved)) return [['?']];
  return null;
}

export function isParts(
  value: readonly (readonly string[])[] | Resolved | null
): value is readonly (readonly string[])[] {
  return Array.isArray(value);
}

export function opaqueList(kind: 'join' | 'bulk'): Resolved {
  const detail =
    kind === 'bulk'
      ? 'bulk() row shape is not visible. Fix: pass an array literal, or map each row to an array literal of values, so the column count is static.'
      : 'join() list is not a static array of fragments. Fix: pass an array literal of sql tags, or write the statement as one template.';
  return { kind: 'bad', rule: 'sql-opaque-fragment', detail };
}

export function fanOverflow(kind: 'join' | 'bulk'): Resolved {
  const detail =
    kind === 'bulk'
      ? 'bulk() has too many alternatives to check. Fix: split the insert.'
      : 'join() has too many alternatives to check. Fix: split the statement.';
  return { kind: 'bad', rule: 'sql-opaque-fragment', detail };
}

export function glueBad(): Resolved {
  return {
    kind: 'bad',
    rule: 'sql-opaque-fragment',
    detail: 'join() and bulk() separators must be string literals.',
  };
}

export function mapCallback(
  node: ts.CallExpression
): ts.ArrowFunction | ts.FunctionExpression | null {
  if (
    !ts.isPropertyAccessExpression(node.expression) ||
    node.expression.name.text !== 'map'
  )
    return null;
  const callback = node.arguments[0];
  if (callback === undefined) return null;
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback))
    return null;
  return callback;
}
