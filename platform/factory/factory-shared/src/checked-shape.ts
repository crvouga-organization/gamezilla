export type Guard<T> = (value: unknown) => value is T;

export type OptionalField<T> = Guard<T | undefined> & {
  readonly optional: true;
};

export type GuardedType<G> = G extends (value: unknown) => value is infer T
  ? T
  : never;

export type Shape = Readonly<Record<string, Guard<unknown>>>;

type RequiredKey<S extends Shape> = {
  [K in keyof S]: S[K] extends { readonly optional: true } ? never : K;
}[keyof S];

type OptionalKey<S extends Shape> = Exclude<keyof S, RequiredKey<S>>;

export type ShapeValue<S extends Shape> = {
  -readonly [K in RequiredKey<S>]: GuardedType<S[K]>;
} & {
  -readonly [K in OptionalKey<S>]?: Exclude<GuardedType<S[K]>, undefined>;
};

export function isObjectValue(
  value: unknown
): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const isString: Guard<string> = (value): value is string =>
  typeof value === 'string';

export const isBoolean: Guard<boolean> = (value): value is boolean =>
  typeof value === 'boolean';

export const isAny: Guard<unknown> = (value): value is unknown =>
  value !== undefined;

export const isSafeInteger: Guard<number> = (value): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value);

export function arrayOf<T>(item: Guard<T>): Guard<readonly T[]> {
  return (value): value is readonly T[] =>
    Array.isArray(value) && value.every((entry) => item(entry));
}

export function optional<T>(item: Guard<T>): OptionalField<T> {
  const guard = (value: unknown): value is T | undefined =>
    value === undefined || item(value);
  return Object.assign(guard, { optional: true as const });
}

export function objectOf<const S extends Shape>(
  shape: S
): Guard<ShapeValue<S>> {
  return (value): value is ShapeValue<S> => {
    if (!isObjectValue(value)) return false;
    return Object.entries(shape).every(([key, guard]) => guard(value[key]));
  };
}

export function checked<T>(guard: Guard<T>, value: unknown, what: string): T {
  if (guard(value)) return value;
  throw new TypeError(`${what} does not have the expected shape`);
}

export function jsonField(value: unknown, key: string): unknown {
  return isObjectValue(value) ? value[key] : undefined;
}
