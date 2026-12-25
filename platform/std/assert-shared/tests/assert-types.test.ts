import { expect, it } from 'bun:test';
import type { Assert } from '@pkgs/assert-root-shared-ts/assert';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;

function proveType<T extends true>(proof: T): void {
  const ok: boolean = proof;
  expect(ok).toBe(true);
}

function checkUnionNarrowing(
  a: Assert,
  phase: 'idle' | 'ready' | 'done',
  maybeText: string | null | undefined,
  maybeWorld: string | undefined
): void {
  a.defined(maybeText, 'must be defined');
  proveType<Equal<typeof maybeText, string>>(true);

  const presentText = present(maybeWorld, 'text');
  proveType<Equal<typeof presentText, string>>(true);

  a.notEquals(phase, 'idle', 'must not be idle');
  proveType<Equal<typeof phase, 'ready' | 'done'>>(true);
}

it('proves compile-time type narrowing for every assertion primitive', () => {
  const a: Assert = assert;
  checkUnionNarrowing(a, 'ready', 'hello', 'world');

  const raw: unknown = 'ready';
  a.equals(raw, 'ready', 'must be ready');
  proveType<Equal<typeof raw, 'ready'>>(true);

  const allowed = ['alpha', 'beta'] as const;
  const candidate: unknown = 'alpha';
  a.contains(allowed, candidate, 'must be in allowed');
  proveType<Equal<typeof candidate, 'alpha' | 'beta'>>(true);

  const allowedSet: ReadonlySet<'x' | 'y'> = new Set<'x' | 'y'>(['x', 'y']);
  const setCandidate: unknown = 'x';
  a.contains(allowedSet, setCandidate, 'must be in set');
  proveType<Equal<typeof setCandidate, 'x' | 'y'>>(true);

  const keyMap: ReadonlyMap<'k1' | 'k2', number> = new Map<'k1' | 'k2', number>(
    [['k1', 1]]
  );
  const mapKey: unknown = 'k1';
  a.hasKey(keyMap, mapKey, 'must exist in map');
  proveType<Equal<typeof mapKey, 'k1' | 'k2'>>(true);

  const items: readonly number[] = [1, 2];
  a.nonEmptyArray(items, 'must have elements');
  proveType<Equal<typeof items, readonly [number, ...number[]]>>(true);

  const unknownArr: unknown = [1];
  a.nonEmptyArray(unknownArr, 'must be non-empty');
  proveType<Equal<typeof unknownArr, [unknown, ...unknown[]]>>(true);

  const flag: unknown = true;
  a.boolean(flag, 'must be boolean');
  proveType<Equal<typeof flag, boolean>>(true);

  const count: unknown = 4;
  a.positiveInteger(count, 'must be positive int');
  proveType<Equal<typeof count, number>>(true);
});
