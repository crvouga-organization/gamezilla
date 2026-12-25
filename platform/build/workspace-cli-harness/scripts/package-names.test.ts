import { describe, expect, test } from 'bun:test';
import { languageOfName, withoutLanguageSuffix } from './languages';
import {
  categoryOfName,
  flatPackageViolations,
  type NamedPackage,
  packageNameViolations,
} from './package-names';

const pkg = (
  path: string,
  category: string,
  language = 'typescript'
): NamedPackage => ({
  dir: path,
  name: `@${path.split('/')[0]}/${path.split('/').at(-1)}`,
  category,
  language,
});

const check = (one: NamedPackage) => packageNameViolations([one]);

describe('a name spells runtime, then language', () => {
  test('suffix parsing', () => {
    expect(languageOfName('@platform/clock-shared-swift')).toBe('swift');
    expect(languageOfName('@platform/codegen-server-ts')).toBe('typescript');
    expect(languageOfName('@platform/game-protocol')).toBeUndefined();
    expect(withoutLanguageSuffix('@platform/clock-shared-swift')).toBe(
      '@platform/clock-shared'
    );
  });

  test('conforming names pass', () => {
    expect(check(pkg('platform/build/codegen-server', 'server'))).toEqual([]);
    expect(
      check(pkg('platform/std/clock-shared-swift', 'isomorphic', 'swift'))
    ).toEqual([]);
    expect(check(pkg('apps/client-swift', 'client', 'swift'))).toEqual([]);
    expect(check(pkg('apps/stack', 'harness'))).toEqual([]);
  });

  test('the runtime suffix spells the category, before the language suffix', () => {
    expect(check(pkg('platform/db/x-client', 'server'))).toEqual([
      'platform/db/x-client: expected suffix -server',
    ]);
    expect(check(pkg('product/play/tools', 'harness'))).toEqual([
      'product/play/tools: expected suffix -harness',
    ]);
    expect(
      check(pkg('platform/std/clock-shared', 'isomorphic', 'swift'))
    ).toEqual(['platform/std/clock-shared: expected suffix -shared-swift']);
  });

  test('a TypeScript name spells no language, any other name spells its own', () => {
    expect(check(pkg('platform/db/new-shared-ts', 'isomorphic'))).toEqual([
      'platform/db/new-shared-ts: expected suffix -shared',
    ]);
    expect(check(pkg('platform/db/a-shared-swift', 'isomorphic'))).toEqual([
      'platform/db/a-shared-swift: expected suffix -shared',
    ]);
    expect(check(pkg('apps/stack-ts', 'harness'))).toEqual([
      'apps/stack-ts: incorrect language suffix',
    ]);
    expect(check(pkg('apps/viewer', 'client', 'swift'))).toEqual([
      'apps/viewer: incorrect language suffix',
    ]);
  });
});

describe('scope, directory and uniqueness', () => {
  test('the scope is the tier directory and the rest is the directory name', () => {
    const named = pkg('platform/db/a-shared', 'isomorphic');
    expect(check({ ...named, dir: 'product/play/a-shared' })).toEqual([
      'product/play/a-shared: expected package name @product/a-shared',
    ]);
    expect(check({ ...named, dir: 'platform/db/b-shared' })).toEqual([
      'platform/db/b-shared: expected package name @platform/b-shared',
    ]);
  });

  test('names are scoped lower-kebab-case', () => {
    for (const name of [
      'a-shared',
      '@platform/A-shared',
      '@platform/a_shared',
      '@other/a-shared',
      7,
    ])
      expect(
        check({ ...pkg('platform/db/a-shared', 'isomorphic'), name })
      ).toEqual([
        'platform/db/a-shared: expected package name @platform/a-shared',
      ]);
    expect(check(pkg('platform/db/A-shared', 'isomorphic'))).toEqual([
      'platform/db/A-shared: invalid workspace placement',
    ]);
  });

  test('two packages never share a name', () => {
    const one = pkg('platform/db/value-shared', 'isomorphic');
    expect(
      packageNameViolations([one, { ...one, dir: 'platform/sql/value-shared' }])
    ).toEqual([
      '@platform/value-shared is the name of both platform/db/value-shared and platform/sql/value-shared',
    ]);
  });
});

const flat = (
  name: string,
  category: string,
  language: string,
  tier = 'pkgs'
): NamedPackage => ({
  dir: `${tier}/${name}`,
  name: `@${tier}/${name}`,
  category,
  language,
});

const checkFlat = (one: NamedPackage) =>
  packageNameViolations([one], flatPackageViolations);

describe('the flat layout: a name spells runtime, then language', () => {
  test('suffix parsing', () => {
    expect(languageOfName('@pkgs/clock-shared-swift')).toBe('swift');
    expect(languageOfName('@pkgs/codegen-root-server-ts')).toBe('typescript');
    expect(languageOfName('@pkgs/game-protocol')).toBeUndefined();
    expect(withoutLanguageSuffix('@pkgs/clock-shared-swift')).toBe(
      '@pkgs/clock-shared'
    );
    expect(categoryOfName('@libs/chess-puzzle-client-ts')).toBe('client');
    expect(categoryOfName('@pkgs/sql-client-root-shared-ts')).toBe(
      'isomorphic'
    );
    expect(categoryOfName('@pkgs/clock-shared-swift')).toBe('isomorphic');
    expect(categoryOfName('@pkgs/friends-root-server-rust')).toBe('server');
    expect(categoryOfName('@apps/product-api-ts')).toBe('server');
    expect(categoryOfName('@apps/admin-api-ts')).toBe('server');
    expect(categoryOfName('@libs/other-api-ts')).toBeUndefined();
    expect(categoryOfName('@libs/harness-ts')).toBe('harness');
    expect(categoryOfName('@pkgs/glicko2-ts')).toBeUndefined();
  });

  test('conforming names pass', () => {
    expect(
      checkFlat(flat('codegen-root-server-ts', 'server', 'typescript'))
    ).toEqual([]);
    expect(
      checkFlat(flat('clock-shared-swift', 'isomorphic', 'swift'))
    ).toEqual([]);
    expect(checkFlat(flat('sync-contracts', 'isomorphic', 'neutral'))).toEqual(
      []
    );
    expect(checkFlat(flat('client-swift', 'client', 'swift', 'apps'))).toEqual(
      []
    );
    expect(
      checkFlat(flat('product-ts', 'harness', 'typescript', 'apps'))
    ).toEqual([]);
  });

  test('the runtime suffix spells the category, before the language suffix', () => {
    expect(checkFlat(flat('x-client-ts', 'server', 'typescript'))).toEqual([
      '@pkgs/x-client-ts is server, so its name ends in -server before any language suffix',
    ]);
    expect(
      checkFlat(flat('tools-ts', 'harness', 'typescript', 'libs'))
    ).toEqual([
      '@libs/tools-ts is harness, so its name ends in -harness before any language suffix',
    ]);
  });
});

describe('the flat layout: language suffixes', () => {
  test('every package ends in its language suffix: none means no language', () => {
    expect(checkFlat(flat('new-shared', 'isomorphic', 'typescript'))).toEqual([
      '@pkgs/new-shared is typescript, so its name ends in -ts',
    ]);
    expect(checkFlat(flat('product', 'harness', 'typescript', 'apps'))).toEqual(
      ['@apps/product is typescript, so its name ends in -ts']
    );
    expect(checkFlat(flat('clock-shared', 'isomorphic', 'swift'))).toEqual([
      '@pkgs/clock-shared is swift, so its name ends in -swift',
    ]);
  });

  test('a name never spells a language it does not declare', () => {
    expect(
      checkFlat(flat('a-shared-swift', 'isomorphic', 'typescript'))
    ).toEqual([
      '@pkgs/a-shared-swift is typescript but its name spells swift (-swift)',
    ]);
    expect(
      checkFlat(flat('sync-contracts-ts', 'isomorphic', 'neutral'))
    ).toEqual([
      '@pkgs/sync-contracts-ts is language-neutral, so its name ends in no language suffix (not -ts)',
    ]);
  });
});

describe('the flat layout: scope, directory and uniqueness', () => {
  test('the scope is the tier directory and the rest is the directory name', () => {
    const named = flat('a-shared-ts', 'isomorphic', 'typescript');
    expect(checkFlat({ ...named, dir: 'libs/a-shared-ts' })).toEqual([
      'libs/a-shared-ts: @pkgs/a-shared-ts lives in libs/a-shared-ts, so it is named @libs/a-shared-ts',
    ]);
    expect(checkFlat({ ...named, dir: 'pkgs/b-shared-ts' })).toEqual([
      'pkgs/b-shared-ts: @pkgs/a-shared-ts lives in pkgs/b-shared-ts, so it is named @pkgs/b-shared-ts',
    ]);
  });

  test('names are scoped lower-kebab-case', () => {
    for (const name of [
      'a-shared-ts',
      '@pkgs/A-shared-ts',
      '@pkgs/a_shared-ts',
      '@other/a-shared-ts',
      7,
    ])
      expect(
        checkFlat({
          dir: 'pkgs/a-shared-ts',
          name,
          category: 'isomorphic',
          language: 'typescript',
        })
      ).toEqual([expect.stringContaining('is not @pkgs/<lower-kebab-case>')]);
  });

  test('two packages never share a name', () => {
    const one = flat('value-shared-ts', 'isomorphic', 'typescript');
    expect(
      packageNameViolations(
        [one, { ...one, dir: 'pkgs/value-shared-ts-copy' }],
        flatPackageViolations
      )
    ).toContain(
      '@pkgs/value-shared-ts is the name of both pkgs/value-shared-ts and pkgs/value-shared-ts-copy'
    );
  });
});
