import { describe, expect, it } from 'bun:test';
import { Assert } from '@pkgs/assert-root-shared-ts/assert';
import { AssertCrashError } from '@pkgs/assert-root-shared-ts/assert-crash-error';
import { ThrowingCrashHandler } from '@pkgs/assert-root-shared-ts/crash-handler-throwing';
import { hotAssert } from '@pkgs/assert-root-shared-ts/hot-asserts';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { ValidationError } from '@pkgs/assert-root-shared-ts/validation-error';

function thrownFrom(run: () => void): unknown {
  try {
    run();
  } catch (e) {
    return e;
  }
  throw new Error('expected the call to throw');
}

function requireAssertCrash(value: unknown): AssertCrashError {
  if (!(value instanceof AssertCrashError)) {
    throw new Error('expected an AssertCrashError');
  }
  return value;
}

describe('ThrowingCrashHandler', () => {
  it('matches in every runtime', () => {
    expect(new ThrowingCrashHandler().match()).toBe(true);
  });

  it('uses priority 10 (beats NodeCrashHandler at 30)', () => {
    expect(new ThrowingCrashHandler().priority).toBe(10);
  });

  it('throws AssertCrashError preserving message + context', () => {
    const handler = new ThrowingCrashHandler();
    const context = { entityType: 'foo', attribute: 'foo/bar' };
    const err = requireAssertCrash(
      thrownFrom(() => handler.crash('boom', context))
    );
    expect(err).toBeInstanceOf(AssertCrashError);
    expect(err.message).toBe('boom');
    expect(err.context).toEqual(context);
    expect(err.isAssertCrash).toBe(true);
    expect(err.name).toBe('AssertCrashError');
  });

  it('throws AssertCrashError with undefined context when omitted', () => {
    const handler = new ThrowingCrashHandler();
    const err = requireAssertCrash(thrownFrom(() => handler.crash('no ctx')));
    expect(err).toBeInstanceOf(AssertCrashError);
    expect(err.context).toBeUndefined();
  });
});

it('test builds enforce hot and permanent assertions while invalid input remains recoverable', () => {
  const unregister = Assert.registerCrashHandler(new ThrowingCrashHandler());
  try {
    for (const check of [assert, hotAssert()]) {
      const active: Assert = check;
      expect(active.isEnabled()).toBe(true);
      expect(() => active.ok(false, 'corrupt state')).toThrow(AssertCrashError);
    }
    const validation: Assert = Assert.validation();
    expect(() => validation.ok(false, 'bad input')).toThrow(ValidationError);
  } finally {
    unregister();
  }
});
