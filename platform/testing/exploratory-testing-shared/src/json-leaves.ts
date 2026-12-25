import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Arbitrary } from 'fast-check';
import fc from 'fast-check';

type Key = string | number;

export type JsonLeaf = {
  readonly path: readonly Key[];
  readonly value: JsonValue;
};

const LEAF_LIMIT = 2_000;

function childrenOf({ path, value }: JsonLeaf): readonly JsonLeaf[] {
  if (Array.isArray(value))
    return value.map((item, at) => ({ path: [...path, at], value: item }));
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).map(([key, item]) => ({
    path: [...path, key],
    value: item,
  }));
}

export function jsonLeaves(
  root: JsonValue,
  wanted: (value: JsonValue) => boolean
): readonly JsonLeaf[] {
  const found: JsonLeaf[] = [];
  const pending: JsonLeaf[] = [{ path: [], value: root }];
  for (let visited = 0; visited < LEAF_LIMIT; visited++) {
    const next = pending.pop();
    if (next === undefined) break;
    if (wanted(next.value)) found.push(next);
    pending.push(...childrenOf(next));
  }
  return found.reverse();
}

export function withLeaves(
  root: JsonValue,
  leaves: readonly JsonLeaf[]
): JsonValue {
  const holder: { root: JsonValue } = { root: structuredClone(root) };
  for (const { path, value } of leaves) {
    let owner: object = holder;
    let key: Key = 'root';
    for (const part of path) {
      const child: unknown = Reflect.get(owner, key);
      if (typeof child !== 'object' || child === null) break;
      owner = child;
      key = part;
    }
    Reflect.set(owner, key, structuredClone(value));
  }
  return holder.root;
}

export function isSmallerScalar(value: JsonValue): boolean {
  return (
    value === true || (Number.isSafeInteger(value) && !Object.is(value, 0))
  );
}

export function scalarBelow(value: JsonValue): Arbitrary<JsonValue> {
  if (typeof value === 'number')
    return fc.integer({ min: Math.min(0, value), max: Math.max(0, value) });
  return value === true ? fc.boolean() : fc.constant(value);
}

export function isShorterList(value: JsonValue): boolean {
  return Array.isArray(value) && value.length > 0;
}

export function listBelow(value: JsonValue): Arbitrary<JsonValue> {
  return Array.isArray(value)
    ? fc.oneof(fc.subarray(value))
    : fc.constant(value);
}
