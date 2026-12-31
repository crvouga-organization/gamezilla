import { expect, test } from 'bun:test';
import { Assert, type AssertErrorMode } from '@platform/assert-shared/assert';
import { AssertCrashError } from '@platform/assert-shared/assert-crash-error';
import { getCrashCount } from '@platform/assert-shared/crash';
import { observeCrashes } from '@platform/assert-shared/crash-observer';
import { assert, validation } from '@platform/assert-shared/singleton';
import { ValidationError } from '@platform/assert-shared/validation-error';

test('enforces ok, fail, and never fail-closed across modes', () => {
  const a: Assert = assert;
  a.ok(true, 'passing condition');
  expect(() => a.ok(false, 'broken invariant', { step: 1 })).toThrow(
    AssertCrashError
  );
  expect(() => a.fail('unconditional failure')).toThrow(AssertCrashError);
  const v: Assert = Assert.validation();
  expect(() => v.ok(false, 'invalid input')).toThrow(ValidationError);
  expect(() => v.fail('invalid state')).toThrow(ValidationError);
});

test('enforces contains for arrays and sets and hasKey for maps', () => {
  const a: Assert = assert;
  const roles = ['owner', 'member'] as const;
  const roleSet = new Set(roles);
  const roleMap = new Map<string, number>([
    ['owner', 1],
    ['member', 2],
  ]);
  a.contains(roles, 'owner', 'must be known role');
  a.contains(roleSet, 'member', 'must be in role set');
  a.hasKey(roleMap, 'owner', 'must have role key');
  expect(() => a.contains(roles, 'guest', 'unknown role')).toThrow(
    AssertCrashError
  );
  expect(() => a.contains(roleSet, 'guest', 'unknown set role')).toThrow(
    AssertCrashError
  );
  expect(() => a.hasKey(roleMap, 'guest', 'missing key')).toThrow(
    AssertCrashError
  );
});

test('enforces enum, oneOf, equals, notEquals, and defined', () => {
  const a: Assert = assert;
  const states = ['idle', 'running'] as const;
  a.enum('idle', states, 'valid state');
  a.oneOf(2, [1, 2, 3] as const, 'valid choice');
  a.equals('idle', 'idle', 'equal literal');
  a.notEquals('running', 'idle', 'must not be idle');
  a.defined(0, 'zero is defined');
  a.defined('', 'empty string is defined');
  a.defined(false, 'false is defined');
  expect(() => a.enum('stopped', states, 'bad state')).toThrow(
    AssertCrashError
  );
  expect(() => a.oneOf(4, [1, 2, 3] as const, 'bad choice')).toThrow(
    AssertCrashError
  );
  expect(() => a.equals('a', 'b', 'mismatch')).toThrow(AssertCrashError);
  expect(() => a.notEquals('a', 'a', 'forbidden value')).toThrow(
    AssertCrashError
  );
  expect(() => a.defined(null, 'null value')).toThrow(AssertCrashError);
  expect(() => a.defined(undefined, 'undefined value')).toThrow(
    AssertCrashError
  );
});

test('enforces numeric, range, and boundedLength contracts', () => {
  const a: Assert = assert;
  a.number(0, 'zero');
  a.number(-3.5, 'negative float');
  a.integer(-7, 'negative int');
  a.nonNegative(0, 'zero non-negative');
  a.nonNegativeInteger(0, 'zero non-negative int');
  a.positive(0.5, 'positive float');
  a.positiveInteger(1, 'positive int');
  a.inRange(5, 0, 10, 'within range');
  a.inRange(0, 0, 0, 'degenerate closed range');
  a.boundedLength([1, 2, 3], 3, 'within length bound');
  a.boundedLength('abc', 3, 'string within length bound');
  expect(() => a.number(Number.NaN, 'nan')).toThrow(AssertCrashError);
  expect(() => a.number(Number.POSITIVE_INFINITY, 'inf')).toThrow(
    AssertCrashError
  );
  expect(() => a.integer(1.5, 'float')).toThrow(AssertCrashError);
  expect(() => a.nonNegative(-0.1, 'neg')).toThrow(AssertCrashError);
  expect(() => a.nonNegativeInteger(-1, 'neg int')).toThrow(AssertCrashError);
  expect(() => a.positive(0, 'zero not positive')).toThrow(AssertCrashError);
  expect(() => a.positiveInteger(0, 'zero not pos int')).toThrow(
    AssertCrashError
  );
  expect(() => a.positiveInteger(1.5, 'float not pos int')).toThrow(
    AssertCrashError
  );
  expect(() => a.inRange(-1, 0, 10, 'below min')).toThrow(AssertCrashError);
  expect(() => a.inRange(11, 0, 10, 'above max')).toThrow(AssertCrashError);
  expect(() => a.inRange(5, 10, 0, 'inverted bounds')).toThrow(
    AssertCrashError
  );
  expect(() => a.boundedLength([1, 2, 3, 4], 3, 'too long')).toThrow(
    AssertCrashError
  );
  expect(() => a.boundedLength('abcd', 3, 'string too long')).toThrow(
    AssertCrashError
  );
});

test('enforces structural and predicate assertions', () => {
  const a: Assert = assert;
  a.boolean(false, 'bool');
  a.string('', 'str');
  a.nonEmptyString('x', 'non-empty');
  a.array([], 'arr');
  a.nonEmptyArray([1], 'non-empty arr');
  a.record({ k: 1 }, 'rec');
  a.field({ k: 1 }, 'k', 'has field');
  a.instanceOf(new RangeError('x'), Error, 'error instance');
  a.predicate(
    'abc' as unknown,
    (v): v is string => typeof v === 'string' && v.startsWith('a'),
    'starts with a'
  );
  a.notThrows(() => 42, 'does not throw');
  a.all(['a', 'b'], (v): asserts v is string => a.string(v, 'item string'));
  const wrapped = a.fn({
    fn: (n: number) => n + 1,
    pre: (n) => a.nonNegativeInteger(n, 'pre n'),
    post: (r) => a.positiveInteger(r, 'post r'),
  });
  expect(wrapped(2)).toBe(3);
  expect(() => wrapped(-1)).toThrow(AssertCrashError);
  expect(() => {
    const unreachable = 'x';
    if (typeof unreachable === 'number') a.never(unreachable, 'unreachable');
    a.fail('unreachable');
  }).toThrow(AssertCrashError);
  expect(() => a.boolean('true', 'not bool')).toThrow(AssertCrashError);
  expect(() => a.string(123, 'not string')).toThrow(AssertCrashError);
  expect(() => a.array('nope', 'not array')).toThrow(AssertCrashError);
  expect(() => a.nonEmptyString('', 'empty')).toThrow(AssertCrashError);
  expect(() => a.nonEmptyArray([], 'empty arr')).toThrow(AssertCrashError);
  expect(() => a.record([], 'array not record')).toThrow(AssertCrashError);
  expect(() => a.record(null, 'null not record')).toThrow(AssertCrashError);
  expect(() => a.field({}, 'missing', 'no field')).toThrow(AssertCrashError);
  expect(() => a.instanceOf({}, Error, 'not error')).toThrow(AssertCrashError);
  expect(() =>
    a.predicate(
      'zzz' as unknown,
      (v): v is string => typeof v === 'string' && v.startsWith('a'),
      'does not start with a'
    )
  ).toThrow(AssertCrashError);
  expect(() =>
    a.notThrows(() => {
      throw new Error('boom');
    }, 'unexpected throw')
  ).toThrow(AssertCrashError);
});

test('bounds diagnostic context depth, arrays, strings, errors, and keys', () => {
  const manyKeys: Record<string, unknown> = {};
  for (let i = 0; i < 40; i++) manyKeys[`k${String(i)}`] = i;
  const err = new AssertCrashError('bounded context', {
    long: 'a'.repeat(600),
    cause: new Error('inner boom'),
    items: Array.from({ length: 20 }, (_, i) => i),
    deep: { a: { b: { c: { d: 1 } } } },
    manyKeys,
  });
  expect(String(err.context?.['long'])).toContain('...(600 chars)');
  expect(err.context?.['cause']).toEqual({
    name: 'Error',
    message: 'inner boom',
  });
  const items = err.context?.['items'];
  expect(Array.isArray(items) && items.length === 17).toBe(true);
  const deep = err.context?.['deep'];
  expect(deep).toBeDefined();
  const many = err.context?.['manyKeys'];
  expect(many).toMatchObject({ __truncatedKeys: 8 });
});

test('guarantees fail-closed crash dispatch, re-entrancy guard, and bounded context', () => {
  const before = getCrashCount();
  let observed = false;
  const dispose = Assert.registerCrashHandler({
    priority: 1,
    match: () => true,
    crash: () => {
      observed = true;
    },
  });
  try {
    const a: Assert = assert;
    expect(() => a.ok(false, 'handler returned normally')).toThrow(
      AssertCrashError
    );
    expect(observed).toBe(true);
    expect(getCrashCount()).toBe(before + 1);
  } finally {
    dispose();
  }

  const circular: Record<string, unknown> = { label: 'loop' };
  circular['self'] = circular;
  const err = new AssertCrashError('circular context', circular);
  expect(err.__assertion_failure).toBe(true);
  expect(err.isAssertCrash).toBe(true);
  expect(err.context?.['self']).toBe('[Circular]');
});

test('every observer hears every crash once, also one that other code catches', () => {
  const heard: string[] = [];
  const hearAs =
    (name: string) =>
    ({ message, context, stack }: AssertCrashError): void => {
      heard.push(`${name}: ${message} ${JSON.stringify(context)}`);
      expect(stack).toContain('assert.test.ts');
    };
  const a: Assert = assert;
  const stopFirst = observeCrashes(hearAs('first'));
  const stopSecond = observeCrashes(hearAs('second'));
  try {
    expect(() => a.ok(false, 'caught', { seat: 2 })).toThrow(AssertCrashError);
    a.ok(true, 'holds');
    expect(heard).toEqual([
      'first: caught {"seat":2}',
      'second: caught {"seat":2}',
    ]);
    stopFirst();
    expect(() => a.ok(false, 'later')).toThrow(AssertCrashError);
    expect(heard.slice(2)).toEqual(['second: later undefined']);
  } finally {
    stopSecond();
  }
  expect(() => a.ok(false, 'nobody observes')).toThrow(AssertCrashError);
  expect(heard).toHaveLength(3);
});

test('an observed crash is always the assertion that failed, and others handle crashes again afterwards', () => {
  const a: Assert = assert;
  const dispose = Assert.registerCrashHandler({
    priority: 1,
    match: () => true,
    crash: (message) => {
      throw new RangeError(`handled ${message}`);
    },
  });
  const stop = observeCrashes(() => undefined);
  try {
    expect(() => a.ok(false, 'observed')).toThrow(AssertCrashError);
    stop();
    expect(() => a.ok(false, 'alone')).toThrow(new RangeError('handled alone'));
  } finally {
    dispose();
  }
});

test('guards against re-entrant crashes without infinite recursion', () => {
  const a: Assert = assert;
  const dispose = Assert.registerCrashHandler({
    priority: 1,
    match: () => true,
    crash: () => {
      a.ok(false, 'nested crash inside handler');
    },
  });
  try {
    expect(() => a.ok(false, 'outer crash')).toThrow(AssertCrashError);
  } finally {
    dispose();
  }
});

test('an enabled assert throws through never', () => {
  const payload: { kind: 'a' | 'b' } = { kind: 'a' };
  Reflect.set(payload, 'kind', 'z');
  const { kind } = payload;
  switch (kind) {
    case 'a':
      break;
    case 'b':
      break;
    default:
      expect(() => assert.never(kind, 'unreachable')).toThrow(AssertCrashError);
  }
});

test('a disabled assert reports nothing through fail, never, or ok', () => {
  const mode: AssertErrorMode = 'noop';
  const disabled = Assert.withErrorMode(mode);
  expect(disabled.isEnabled()).toBe(false);
  expect(() => disabled.fail('x')).not.toThrow();
  expect(() => disabled.ok(false, 'x')).not.toThrow();
  const payload: { kind: 'a' | 'b' } = { kind: 'a' };
  Reflect.set(payload, 'kind', 'z');
  const { kind } = payload;
  switch (kind) {
    case 'a':
      break;
    case 'b':
      break;
    default:
      expect(() => disabled.never(kind, 'x')).not.toThrow();
  }
});

test('rejected input keeps its message and context without counting as a crash', () => {
  const before = getCrashCount();
  validation.ok(true, 'valid');
  const failure = () =>
    validation.ok(false, 'operation unavailable', { step: 3 });
  expect(failure).toThrow(ValidationError);
  expect(failure).toThrow('operation unavailable');
  try {
    failure();
  } catch (error) {
    expect(error).toMatchObject({ context: { step: 3 } });
  }
  expect(getCrashCount()).toBe(before);
});
