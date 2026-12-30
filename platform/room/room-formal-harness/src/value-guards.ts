import type { Guard, OptionalGuard } from './json-guard';

export const text: Guard<string> = (value): value is string =>
  typeof value === 'string';

export const num: Guard<number> = (value): value is number =>
  typeof value === 'number';

export const anything: Guard<unknown> = (_value): _value is unknown => true;

export function literal<V extends string | number | boolean>(
  expected: V
): Guard<V> {
  return (value): value is V => value === expected;
}

export function oneOf<V extends string>(options: readonly V[]): Guard<V> {
  return (value): value is V => options.some((option) => option === value);
}

export function optional<T>(guard: Guard<T>): OptionalGuard<T> {
  const check = (value: unknown): value is T | undefined =>
    value === undefined || guard(value);
  return Object.assign(check, { isOptional: true as const });
}

export function anyOf<T>(...guards: readonly Guard<T>[]): Guard<T> {
  return (value): value is T => guards.some((guard) => guard(value));
}

export function list<T>(item: Guard<T>): Guard<readonly T[]> {
  return (value): value is readonly T[] =>
    Array.isArray(value) && value.every((entry) => item(entry));
}
