import { expect, expectTypeOf, test } from 'bun:test';
import glob, { any, capture, makeRe } from '@platform/glob-match-shared';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import type matcher from '../src/index.d.ts';

test('the CommonJS surface accepts readonly patterns and distinguishes a missing capture', () => {
  expectTypeOf<typeof matcher.capture>().returns.toEqualTypeOf<
    string[] | null
  >();
  expectTypeOf<typeof matcher.makeRe>().returns.toEqualTypeOf<RegExp>();
  expectTypeOf<typeof matcher.any>().returns.toEqualTypeOf<boolean>();
  const patterns = ['*.json', '*.ts'] as const;
  expect(any('index.ts', patterns, { nocase: true })).toBe(true);
  expect(capture('*.json', 'index.ts')).toBeNull();
  expect(makeRe('*.json', { nocase: true }).test('index.JSON')).toBe(true);
});

test('named ESM imports expose the CommonJS matcher functions', () => {
  expect(glob).toEqual({ any, capture, makeRe });
});

test('catalog locales are captured and source exclusions match braces and globstars', () => {
  expect(
    glob.capture(
      'product/play/locales/*/messages.po',
      'product/play/locales/en/messages.po'
    )
  ).toEqual(['en']);
  expect(
    glob.capture(
      'product/play/locales/*/messages.po',
      'product/play/messages.po'
    )
  ).toBeNull();
  expect(
    glob.any('product/play/foo/tests/example.test.ts', [
      '**/tests/**',
      '**/*.{js,ts}',
    ])
  ).toBe(true);
  expect(glob.any('product/play/foo/source.ts', ['**/tests/**'])).toBe(false);
  expect(
    glob
      .makeRe('**/.cache/**', { dot: true, lookbehinds: false })
      .test('product/play/foo/.cache/a')
  ).toBe(true);
});

test('glob compilation rejects the advisory input before recursion or regex compilation', () => {
  // regression: build-glob-nested-braces
  const pattern = '{'.repeat(12000) + 'a,b' + '}'.repeat(12000);
  expect(() => glob.any('a', pattern)).toThrow(
    'Glob nesting exceeds 64 levels'
  );
  expect(() => glob.makeRe(pattern)).toThrow('Glob nesting exceeds 64 levels');
  expect(() => glob.capture(pattern, 'a')).toThrow(
    'Glob nesting exceeds 64 levels'
  );
});

test('catalog capture preserves every generated locale', () => {
  assertProperty(
    'catalog capture',
    fc.property(fc.stringMatching(/^[a-z]{2,8}$/), (locale) => {
      expect(
        glob.capture('locales/*/messages.po', `locales/${locale}/messages.po`)
      ).toEqual([locale]);
      expect(
        glob.any(`locales/${locale}/messages.po`, 'locales/*/messages.po')
      ).toBe(true);
    })
  );
});

test('all excessive nesting depths fail with a bounded validation error', () => {
  assertProperty(
    'bounded glob nesting',
    fc.property(fc.integer({ min: 65, max: 15000 }), (depth) => {
      expect(() =>
        glob.makeRe('{'.repeat(depth) + 'a,b' + '}'.repeat(depth))
      ).toThrow(TypeError);
    })
  );
});
