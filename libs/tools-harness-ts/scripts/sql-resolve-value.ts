import ts from 'typescript';
import { SQL_KINDS } from './sql-resolve-kinds';
import { unwrap } from './sql-resolve-session';
import type { Binding, Kind, Resolved } from './sql-resolve-types';
import { STEP_LIMIT, STEP_LIMIT_DETAIL } from './sql-resolve-types';

export function tagKind(
  expr: ts.Expression,
  env: ReadonlyMap<string, Binding>
): Kind | null {
  const node = unwrap(expr);
  if (!ts.isIdentifier(node)) return null;
  const binding = env.get(node.text);
  if (binding === undefined) return null;
  return kindOf(binding.kind);
}

export function limitBad(): Resolved {
  return {
    kind: 'bad',
    rule: 'sql-unsupported',
    detail: STEP_LIMIT_DETAIL,
  };
}

export function storedBinding(resolved: Resolved): Binding | null {
  if (resolved.kind === 'bad')
    return { kind: 'bad', rule: resolved.rule, detail: resolved.detail };
  if (resolved.kind === 'literal')
    return { kind: 'text', value: resolved.value };
  if (resolved.kind === 'literals')
    return { kind: 'list', values: resolved.values };
  return storedShape(resolved);
}

function storedShape(resolved: Resolved): Binding | null {
  if (resolved.kind === 'value') return { kind: 'value' };
  if (resolved.kind === 'table') return { kind: 'table', name: resolved.name };
  if (resolved.kind === 'tables')
    return { kind: 'tables', names: resolved.names };
  if (resolved.kind === 'sqls' && resolved.sqls.length === 1) {
    const sql = resolved.sqls[0];
    return sql === undefined ? null : { kind: 'fragment', sql };
  }
  return null;
}

export function literalValues(resolved: Resolved): readonly string[] | null {
  if (resolved.kind === 'literal') return [resolved.value];
  if (resolved.kind === 'literals') return resolved.values;
  return null;
}

export function loopValues(
  resolved: Resolved | null
): readonly string[] | null {
  if (resolved === null) return null;
  if (resolved.kind === 'table') return [resolved.name];
  if (resolved.kind === 'tables') return resolved.names;
  return literalValues(resolved);
}

export function isParameter(resolved: Resolved): boolean {
  return (
    resolved.kind === 'value' ||
    resolved.kind === 'literal' ||
    resolved.kind === 'literals'
  );
}

export function kindOf(kind: string): Kind | null {
  if (!SQL_KINDS.has(kind)) return null;
  if (kind === 'sql') return 'sql';
  if (kind === 'ident') return 'ident';
  if (kind === 'idents') return 'idents';
  if (kind === 'raw') return 'raw';
  if (kind === 'unsafe') return 'unsafe';
  if (kind === 'join') return 'join';
  if (kind === 'bulk') return 'bulk';
  if (kind === 'empty') return 'empty';
  return null;
}

export function fan(
  left: readonly string[],
  right: readonly string[]
): string[] {
  const out: string[] = [];
  for (const prefix of left)
    for (const suffix of right) out.push(`${prefix}${suffix}`);
  return out;
}

export function looksLikeSql(text: string): boolean {
  return /^(?:select|insert|update|delete|with|pragma|create|drop|alter|begin|commit|rollback|vacuum|explain)\b/i.test(
    text.trim()
  );
}

export function executableSqlText(
  argument: ts.Expression,
  resolved: Resolved | null
): string | null {
  const structural = sqlTextFromTree(unwrap(argument));
  if (structural !== null) return structural;
  return resolvedSqlText(resolved);
}

function resolvedSqlText(resolved: Resolved | null): string | null {
  if (resolved?.kind === 'literal') return resolved.value;
  if (resolved?.kind !== 'literals') return null;
  return resolved.values.find((value) => looksLikeSql(value)) ?? null;
}

function sqlTextFromTree(start: ts.Expression): string | null {
  const pending: ts.Expression[] = [start];
  for (let steps = 0; steps < STEP_LIMIT; steps += 1) {
    if (pending.length === 0) return null;
    const node = pending.pop();
    if (node === undefined) return null;
    const text = ownSqlText(node);
    if (text !== null) return text;
    pushPlus(pending, node);
  }
  return null;
}

function ownSqlText(node: ts.Expression): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    return node.text;
  if (ts.isTemplateExpression(node)) return node.head.text;
  return null;
}

function pushPlus(pending: ts.Expression[], node: ts.Expression): void {
  if (!ts.isBinaryExpression(node)) return;
  if (node.operatorToken.kind !== ts.SyntaxKind.PlusToken) return;
  pending.push(unwrap(node.right));
  pending.push(unwrap(node.left));
}
