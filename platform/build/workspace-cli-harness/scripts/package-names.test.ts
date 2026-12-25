import { describe, expect, test } from 'bun:test';
import { languageOfName, withoutLanguageSuffix } from './languages';
import { type NamedPackage, packageNameViolations } from './package-names';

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
