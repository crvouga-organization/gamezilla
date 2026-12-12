import type ts from 'typescript';
import type { Alternative, Guards, Value } from './sql-value';

const ALTERNATIVE_LIMIT = 64;

export function fragment(sql: string): Alternative {
  return { sql, when: new Map(), origins: [] };
}

export function statements(...texts: readonly string[]): Value {
  return { kind: 'sqls', sqls: texts.map(fragment) };
}

function mergedGuards(left: Guards, right: Guards): Guards | null {
  const merged = new Map(left);
  for (const [key, expected] of right) {
    if (merged.get(key) === !expected) return null;
    merged.set(key, expected);
  }
  return merged;
}

function identity(alternative: Alternative): string {
  const guards = [...alternative.when].map(
    ([key, expected]) => `${key}=${String(expected)}`
  );
  const missing = alternative.missing === true ? '!' : '';
  return `${missing}${alternative.sql}\n${guards.sort().join('&')}`;
}

export function distinct(
  alternatives: readonly Alternative[]
): readonly Alternative[] {
  const seen = new Map<string, Alternative>();
  for (const alternative of alternatives) {
    const key = identity(alternative);
    const previous = seen.get(key);
    const origins = [...(previous?.origins ?? []), ...alternative.origins];
    seen.set(key, { ...alternative, origins: [...new Set(origins)] });
  }
  return [...seen.values()];
}

function pair(left: Alternative, right: Alternative): Alternative | null {
  const when = mergedGuards(left.when, right.when);
  if (when === null) return null;
  return {
    sql: `${left.sql}${right.sql}`,
    when,
    origins: [...new Set([...left.origins, ...right.origins])],
    missing: left.missing === true || right.missing === true,
  };
}

export function concatenate(
  left: readonly Alternative[],
  right: readonly Alternative[]
): readonly Alternative[] | null {
  if (left.length * right.length > ALTERNATIVE_LIMIT * ALTERNATIVE_LIMIT)
    return null;
  const combined = left.flatMap((head) =>
    right.flatMap((tail) => pair(head, tail) ?? [])
  );
  const unique = distinct(combined);
  return unique.length > ALTERNATIVE_LIMIT ? null : unique;
}

export function appended(
  alternatives: readonly Alternative[],
  text: string
): readonly Alternative[] {
  return alternatives.map((alternative) => ({
    ...alternative,
    sql: `${alternative.sql}${text}`,
  }));
}

export function guarded(
  alternatives: readonly Alternative[],
  key: string,
  expected: boolean
): readonly Alternative[] {
  const guard = new Map([[key, expected]]);
  return alternatives.flatMap((alternative) => {
    const when = mergedGuards(alternative.when, guard);
    return when === null ? [] : [{ ...alternative, when }];
  });
}

export function composedFrom(
  alternatives: readonly Alternative[],
  node: ts.Node
): readonly Alternative[] {
  return alternatives.map((alternative) => ({
    ...alternative,
    origins: [...new Set([node, ...alternative.origins])],
  }));
}
