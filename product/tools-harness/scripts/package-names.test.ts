import { describe, expect, test } from 'bun:test';
import { languageOfName, withoutLanguageSuffix } from './languages';
import {
  categoryOfName,
  type NamedPackage,
  packageNameViolations,
} from './package-names';

const pkg = (
  name: string,
  category: string,
  language: string,
  tier = 'platform'
): NamedPackage => ({
  dir: `${tier}/${name}`,
  name: `@${tier}/${name}`,
  category,
  language,
});

const check = (one: NamedPackage) => packageNameViolations([one]);

describe('a name spells runtime, then language', () => {
  test('suffix parsing', () => {
    expect(languageOfName('@platform/clock-shared-swift')).toBe('swift');
    expect(languageOfName('@platform/codegen-server')).toBeUndefined();
    expect(languageOfName('@platform/game-protocol')).toBeUndefined();
    expect(withoutLanguageSuffix('@platform/clock-shared-swift')).toBe(
      '@platform/clock-shared'
    );
    expect(categoryOfName('@product/chess-puzzle-client')).toBe('client');
    expect(categoryOfName('@platform/sql-client-shared')).toBe('isomorphic');
    expect(categoryOfName('@platform/clock-shared-swift')).toBe('isomorphic');
    expect(categoryOfName('@platform/friends-server-rust')).toBe('server');
    expect(categoryOfName('@apps/product-api')).toBe('server');
    expect(categoryOfName('@apps/admin-api')).toBe('server');
    expect(categoryOfName('@product/other-api')).toBeUndefined();
    expect(categoryOfName('@product/app-harness')).toBe('harness');
    expect(categoryOfName('@platform/glicko2')).toBeUndefined();
  });

  test('conforming names pass', () => {
    expect(check(pkg('codegen-server', 'server', 'typescript'))).toEqual([]);
    expect(check(pkg('clock-shared-swift', 'isomorphic', 'swift'))).toEqual([]);
    expect(check(pkg('sync-contracts', 'isomorphic', 'neutral'))).toEqual([]);
    expect(check(pkg('client-swift', 'client', 'swift', 'apps'))).toEqual([]);
    expect(check(pkg('product', 'harness', 'typescript', 'apps'))).toEqual([]);
  });

  test('the runtime suffix spells the category, before the language suffix', () => {
    expect(check(pkg('x-client', 'server', 'typescript'))).toEqual([
      '@platform/x-client is server, so its name ends in -server before any language suffix',
    ]);
    expect(check(pkg('tools', 'harness', 'typescript', 'product'))).toEqual([
      '@product/tools is harness, so its name ends in -harness before any language suffix',
    ]);
  });

  test('only languages other than TypeScript are spelled', () => {
    expect(check(pkg('new-shared', 'isomorphic', 'typescript'))).toEqual([]);
    expect(check(pkg('new-shared-ts', 'isomorphic', 'typescript'))).toEqual([
      '@platform/new-shared-ts is isomorphic, so its name ends in -shared before any language suffix',
      '@platform/new-shared-ts ends in -ts: TypeScript is the default, only other languages are spelled',
    ]);
    expect(check(pkg('clock-shared', 'isomorphic', 'swift'))).toEqual([
      '@platform/clock-shared is swift, so its name ends in -swift',
    ]);
  });

  test('a name never spells a language it does not declare', () => {
    expect(check(pkg('a-shared-swift', 'isomorphic', 'typescript'))).toEqual([
      '@platform/a-shared-swift is typescript, so its name ends in no language suffix (not -swift)',
    ]);
    expect(check(pkg('sync-contracts-swift', 'isomorphic', 'neutral'))).toEqual(
      [
        '@platform/sync-contracts-swift is neutral, so its name ends in no language suffix (not -swift)',
      ]
    );
  });

  test('root is not spelled', () => {
    expect(check(pkg('room-root-server', 'server', 'typescript'))).toEqual([
      '@platform/room-root-server spells root: the main package of a context is <context>-<runtime>',
    ]);
  });
});

describe('scope, directory and uniqueness', () => {
  test('the scope is the tier directory and the rest is the directory name', () => {
    const named = pkg('a-shared', 'isomorphic', 'typescript');
    expect(check({ ...named, dir: 'product/a-shared' })).toEqual([
      'product/a-shared: @platform/a-shared lives in product/a-shared, so it is named @product/a-shared',
    ]);
    expect(check({ ...named, dir: 'platform/b-shared' })).toEqual([
      'platform/b-shared: @platform/a-shared lives in platform/b-shared, so it is named @platform/b-shared',
    ]);
  });

  test('names are scoped lower-kebab-case', () => {
    for (const name of [
      'a-shared',
      '@platform/A-shared',
      '@platform/a_shared-ts',
      '@other/a-shared',
      7,
    ])
      expect(
        check({
          dir: 'platform/a-shared',
          name,
          category: 'isomorphic',
          language: 'typescript',
        })
      ).toEqual([
        expect.stringContaining('is not @platform/<lower-kebab-case>'),
      ]);
  });

  test('two packages never share a name', () => {
    const one = pkg('value-shared', 'isomorphic', 'typescript');
    expect(
      packageNameViolations([
        one,
        { ...one, dir: 'platform/value-shared-copy' },
      ])
    ).toContain(
      '@platform/value-shared is the name of both platform/value-shared and platform/value-shared-copy'
    );
  });
});
