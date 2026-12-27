import { registerCrashHandler as addCrashHandler, crash } from './crash';
import type { CrashHandler } from './crash-handler';
import { ValidationError } from './validation-error';

export type AssertErrorMode = 'validation' | 'crash' | 'noop';

export class Assert {
  static validation(): Assert {
    return new Assert('validation');
  }

  static crash(): Assert {
    return new Assert('crash');
  }

  static noop(): Assert {
    return new Assert('noop');
  }

  static withErrorMode(errorMode: AssertErrorMode): Assert {
    return new Assert(errorMode);
  }

  static registerCrashHandler(handler: CrashHandler): () => void {
    return addCrashHandler(handler);
  }

  registerCrashHandler(handler: CrashHandler): () => void {
    return Assert.registerCrashHandler(handler);
  }

  private constructor(private readonly errorMode: AssertErrorMode = 'crash') {}

  isEnabled(): boolean {
    return this.errorMode !== 'noop';
  }

  private abort(message: string, context?: Record<string, unknown>): never {
    if (this.errorMode === 'validation') {
      throw new ValidationError(message, context);
    }
    crash(false, message, context);
  }

  ok(
    condition: boolean,
    message: string,
    context?: Record<string, unknown>
  ): asserts condition {
    if (condition || this.errorMode === 'noop') return;
    this.abort(message, context);
  }

  fail(message: string, context?: Record<string, unknown>): never;
  fail(message: string, context?: Record<string, unknown>): void {
    if (this.errorMode !== 'noop') this.abort(message, context);
  }

  never(
    value: never,
    message: string,
    context?: Record<string, unknown>
  ): never;
  never(
    value: never,
    message: string,
    context?: Record<string, unknown>
  ): void {
    if (this.errorMode !== 'noop') this.abort(message, { ...context, value });
  }

  enum<T extends string>(
    value: unknown,
    values: readonly T[],
    message: string,
    context?: Record<string, unknown>
  ): asserts value is T {
    if (this.errorMode === 'noop') return;
    if (typeof value === 'string') {
      for (const v of values) {
        if (v === value) return;
      }
    }
    this.abort(message, { ...context, value, values });
  }

  oneOf<const T>(
    value: unknown,
    values: readonly T[],
    message: string,
    context?: Record<string, unknown>
  ): asserts value is T {
    if (this.errorMode === 'noop') return;
    for (const v of values) {
      if (v === value) return;
    }
    this.abort(message, { ...context, value, values });
  }

  contains<T>(
    collection: readonly T[] | ReadonlySet<T>,
    value: unknown,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is T {
    if (this.errorMode === 'noop') return;
    if (Array.isArray(collection)) {
      if (Array.prototype.includes.call(collection, value)) return;
      this.abort(message, { ...context, value, size: collection.length });
    }
    if (collection instanceof Set) {
      if (Set.prototype.has.call(collection, value)) return;
      this.abort(message, { ...context, value, size: collection.size });
    }
    this.abort(message, { ...context, value });
  }

  hasKey<K, V>(
    map: ReadonlyMap<K, V>,
    key: unknown,
    message: string,
    context?: Record<string, unknown>
  ): asserts key is K {
    if (Map.prototype.has.call(map, key) || this.errorMode === 'noop') return;
    this.abort(message, { ...context, key, size: map.size });
  }

  array(
    value: unknown,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is unknown[] {
    if (Array.isArray(value) || this.errorMode === 'noop') return;
    this.abort(message, { ...context, value });
  }

  nonEmptyArray<T>(
    value: readonly T[],
    message: string,
    context?: Record<string, unknown>
  ): asserts value is readonly [T, ...T[]];
  nonEmptyArray(
    value: unknown,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is [unknown, ...unknown[]];
  nonEmptyArray(
    value: unknown,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is [unknown, ...unknown[]] {
    if (
      (Array.isArray(value) && value.length > 0) ||
      this.errorMode === 'noop'
    ) {
      return;
    }
    this.abort(message, { ...context, value });
  }

  defined<T>(
    value: T | null | undefined,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is NonNullable<T> {
    if ((value !== undefined && value !== null) || this.errorMode === 'noop') {
      return;
    }
    this.abort(message, { ...context, value });
  }

  equals<const T>(
    actual: unknown,
    expected: T,
    message: string,
    context?: Record<string, unknown>
  ): asserts actual is T {
    if (actual === expected || this.errorMode === 'noop') return;
    this.abort(message, { ...context, actual, expected });
  }

  notEquals<T, const U>(
    actual: T,
    forbidden: U,
    message: string,
    context?: Record<string, unknown>
  ): asserts actual is Exclude<T, U> {
    const candidate: unknown = actual;
    if (candidate !== forbidden || this.errorMode === 'noop') return;
    this.abort(message, { ...context, actual, forbidden });
  }

  field<O extends object, K extends PropertyKey>(
    value: O,
    field: K,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is O & Record<K, unknown> {
    if (field in value || this.errorMode === 'noop') return;
    this.abort(message, { ...context, value, field });
  }

  instanceOf<T>(
    value: unknown,
    ctor: abstract new (...args: never[]) => T,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is T {
    if (value instanceof ctor || this.errorMode === 'noop') return;
    this.abort(message, { ...context, value, ctor: ctor.name });
  }

  record(
    value: unknown,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is Record<string, unknown> {
    if (
      (value !== null && typeof value === 'object' && !Array.isArray(value)) ||
      this.errorMode === 'noop'
    ) {
      return;
    }
    this.abort(message, { ...context, value });
  }

  boolean(
    value: unknown,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is boolean {
    if (typeof value === 'boolean' || this.errorMode === 'noop') return;
    this.abort(message, { ...context, value, type: typeof value });
  }

  string(
    value: unknown,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is string {
    if (typeof value === 'string' || this.errorMode === 'noop') return;
    this.abort(message, { ...context, value, type: typeof value });
  }

  nonEmptyString(
    value: unknown,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is string {
    if (
      (typeof value === 'string' && value.length > 0) ||
      this.errorMode === 'noop'
    ) {
      return;
    }
    this.abort(message, { ...context, value });
  }

  number(
    value: unknown,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is number {
    if (
      (typeof value === 'number' && Number.isFinite(value)) ||
      this.errorMode === 'noop'
    ) {
      return;
    }
    this.abort(message, { ...context, value, type: typeof value });
  }

  integer(
    value: unknown,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is number {
    if (
      (typeof value === 'number' && Number.isSafeInteger(value)) ||
      this.errorMode === 'noop'
    ) {
      return;
    }
    this.abort(message, { ...context, value, type: typeof value });
  }

  nonNegative(
    value: unknown,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is number {
    if (
      (typeof value === 'number' && Number.isFinite(value) && value >= 0) ||
      this.errorMode === 'noop'
    ) {
      return;
    }
    this.abort(message, { ...context, value });
  }

  nonNegativeInteger(
    value: unknown,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is number {
    if (
      (typeof value === 'number' &&
        Number.isSafeInteger(value) &&
        value >= 0) ||
      this.errorMode === 'noop'
    ) {
      return;
    }
    this.abort(message, { ...context, value });
  }

  positive(
    value: unknown,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is number {
    if (
      (typeof value === 'number' && Number.isFinite(value) && value > 0) ||
      this.errorMode === 'noop'
    ) {
      return;
    }
    this.abort(message, { ...context, value });
  }

  positiveInteger(
    value: unknown,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is number {
    if (
      (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) ||
      this.errorMode === 'noop'
    ) {
      return;
    }
    this.abort(message, { ...context, value });
  }

  inRange(value: number, min: number, max: number, message: string): void {
    if (
      this.errorMode === 'noop' ||
      (Number.isFinite(value) &&
        Number.isFinite(min) &&
        Number.isFinite(max) &&
        value >= min &&
        value <= max)
    ) {
      return;
    }
    this.abort(message, { value, min, max });
  }

  boundedLength(
    value: string | readonly unknown[],
    maxLength: number,
    message: string,
    context?: Record<string, unknown>
  ): void {
    if (
      this.errorMode === 'noop' ||
      (Number.isSafeInteger(maxLength) &&
        maxLength >= 0 &&
        value.length <= maxLength)
    ) {
      return;
    }
    this.abort(message, { ...context, length: value.length, maxLength });
  }

  predicate<T, U extends T>(
    value: T,
    guard: (candidate: T) => candidate is U,
    message: string,
    context?: Record<string, unknown>
  ): asserts value is U {
    if (this.errorMode === 'noop' || guard(value)) return;
    this.abort(message, { ...context, value });
  }

  notThrows(
    fn: () => unknown,
    message: string,
    context?: Record<string, unknown>
  ): asserts fn is () => unknown {
    if (!this.isEnabled()) return;
    try {
      fn();
      return;
    } catch (error) {
      this.abort(message, { ...context, error });
    }
  }

  all<T>(
    values: unknown,
    fn: (value: unknown) => asserts value is T
  ): asserts values is T[] {
    if (!this.isEnabled()) return;
    this.array(values, 'values must be an array');
    for (const value of values) {
      fn(value);
    }
  }

  fn<Args extends unknown[], Result>(
    checks: {
      fn: (...args: Args) => Result;
      pre?: (...args: Args) => void;
      post?: (returnValue: Result) => void;
    },
    message?: string,
    context?: Record<string, unknown>
  ): (...args: Args) => Result {
    if (!this.isEnabled()) return checks.fn;
    return (...args: Args) => {
      if (checks.pre) {
        this.notThrows(
          () => checks.pre?.(...args),
          message ?? 'Pre-check failed',
          context
        );
      }
      const returnValue = checks.fn(...args);
      if (checks.post) {
        this.notThrows(
          () => checks.post?.(returnValue),
          message ?? 'Post-check failed',
          context
        );
      }
      return returnValue;
    };
  }
}
