import { expect, expectTypeOf, test } from 'bun:test';
import '../src/ts-reset';

test('unvalidated JSON stays unknown until narrowed', () => {
  const answer = JSON.parse('{"ready":true}');
  expectTypeOf<typeof answer>().toBeUnknown();
  expect(answer).toEqual({ ready: true });
});

test('filtering out falsy values removes null and undefined from the result type', () => {
  const values: (string | null | undefined)[] = ['kept', null, undefined];
  const filtered = values.filter(Boolean);
  expectTypeOf(filtered).toEqualTypeOf<string[]>();
  expect(filtered).toEqual(['kept']);
});
