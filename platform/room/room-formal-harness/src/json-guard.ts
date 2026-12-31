export type Guard<T> = (value: unknown) => value is T;

export type Infer<G> = G extends Guard<infer T> ? T : never;

export type OptionalGuard<T> = Guard<T | undefined> & {
  readonly isOptional: true;
};

type Fields = Readonly<Record<string, Guard<unknown>>>;

type RequiredFields<S extends Fields> = {
  readonly [K in keyof S as S[K] extends OptionalGuard<unknown>
    ? never
    : K]: Infer<S[K]>;
};

type OptionalFields<S extends Fields> = {
  readonly [K in keyof S as S[K] extends OptionalGuard<unknown>
    ? K
    : never]?: Exclude<Infer<S[K]>, undefined>;
};

export type Shaped<S extends Fields> = RequiredFields<S> & OptionalFields<S>;

export function isRecord(
  value: unknown
): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function fieldOf(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

export function shape<S extends Fields>(fields: S): Guard<Shaped<S>> {
  return (value): value is Shaped<S> =>
    isRecord(value) &&
    Object.entries(fields).every(([key, guard]) => guard(value[key]));
}

export function parseWith<T>(guard: Guard<T>, value: unknown, what: string): T {
  if (guard(value)) return value;
  throw new TypeError(`${what} does not have the expected shape`);
}
