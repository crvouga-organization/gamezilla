import type ts from 'typescript';

export type Guards = ReadonlyMap<string, boolean>;

export type Alternative = {
  readonly sql: string;
  readonly when: Guards;
  readonly origins: readonly ts.Node[];
  readonly missing?: boolean;
};

export const MIXED = 'conditional SQL mixes values and fragments';

export type Value =
  | { readonly kind: 'value' }
  | { readonly kind: 'literal'; readonly value: string }
  | { readonly kind: 'literals'; readonly values: readonly string[] }
  | { readonly kind: 'table'; readonly name: string }
  | { readonly kind: 'tables'; readonly names: readonly string[] }
  | { readonly kind: 'sqls'; readonly sqls: readonly Alternative[] }
  | { readonly kind: 'bad'; readonly rule: string; readonly detail: string };

export type Builtin =
  | 'sql'
  | 'ident'
  | 'idents'
  | 'raw'
  | 'unsafe'
  | 'join'
  | 'bulk'
  | 'empty';

export type Binding =
  | Value
  | { readonly kind: 'builtin'; readonly name: Builtin };

export const SCALAR: Value = { kind: 'value' };

export function bad(rule: string, detail: string): Value {
  return { kind: 'bad', rule, detail };
}

export function opaque(detail: string): Value {
  return bad('sql-opaque-fragment', detail);
}

export function literalsOf(value: Value | null): readonly string[] | null {
  if (value?.kind === 'literal') return [value.value];
  if (value?.kind === 'literals') return value.values;
  return null;
}

export function isScalar(value: Value): boolean {
  return value.kind === 'value' || literalsOf(value) !== null;
}

export function loopValues(value: Value | null): readonly string[] | null {
  if (value?.kind === 'table') return [value.name];
  if (value?.kind === 'tables') return value.names;
  return literalsOf(value);
}
