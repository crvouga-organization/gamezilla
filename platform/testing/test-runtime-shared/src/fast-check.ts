import type { Arbitrary } from 'fast-check';
import fc from 'fast-check';
import type { Gen } from './gen';
import type { JsonValue } from './json';
import type { Rng } from './rng';

type RandomGenOver = {
  clone(): RandomGenOver;
  next(): [number, RandomGenOver];
  unsafeNext(): number;
  getState(): readonly number[];
  unsafeJump(): void;
  jump(): RandomGenOver;
};

function randomGeneratorOver(rng: Rng): RandomGenOver {
  const self: RandomGenOver = {
    clone() {
      return self;
    },
    next(): [number, RandomGenOver] {
      return [self.unsafeNext(), self];
    },
    unsafeNext(): number {
      return (rng.next() * 0x100000000) | 0;
    },
    getState(): readonly number[] {
      return [];
    },
    unsafeJump() {},
    jump() {
      return self;
    },
  };
  return self;
}

export function gen<T>(arbitrary: Arbitrary<T>): Gen<T> {
  return (rng) => {
    const random = new fc.Random(randomGeneratorOver(rng));
    return arbitrary.generate(random, undefined).value;
  };
}

export function scalarBelow(value: JsonValue): Arbitrary<JsonValue> {
  if (typeof value === 'number')
    return fc.integer({ min: Math.min(0, value), max: Math.max(0, value) });
  return value === true ? fc.boolean() : fc.constant(value);
}

export function listBelow(value: JsonValue): Arbitrary<JsonValue> {
  return Array.isArray(value)
    ? fc.oneof(fc.subarray(value))
    : fc.constant(value);
}
