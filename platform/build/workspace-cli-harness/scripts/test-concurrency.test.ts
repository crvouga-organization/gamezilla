import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { testConcurrency } from '@platform/os-server/test-concurrency';
import { assertProperty } from '@platform/property-shared/assert-property';
import { $ } from 'bun';
import fc from 'fast-check';
import { asRecord, asStringMap, requiredField } from './json-checks';
import { localVerifyEnv } from './local-verify-queue';

function scriptsOf(manifestPath: string): Readonly<Record<string, string>> {
  const manifest = asRecord(
    JSON.parse(readFileSync(manifestPath, 'utf8')),
    manifestPath
  );
  return requiredField(manifest, 'scripts', asStringMap, manifestPath);
}

// regression: local-verify-product-contract-concurrency
test('product unit shards respect local test concurrency', async () => {
  const scripts = scriptsOf(
    join(import.meta.dirname, '../../../../apps/stack/package.json')
  );
  // regression: retired-model-tasks-in-coverage
  const shards = Object.entries(scripts).filter(
    ([name]) => name === 'test' || /^test:unit:\d+$/.test(name)
  );
  expect(shards.some(([name]) => name === 'test')).toBe(true);
  for (const [, command] of shards)
    expect(command).toContain(
      '--max-concurrency=$(bun ../../platform/system/os-server/src/test-concurrency.ts)'
    );
  const cli = join(
    import.meta.dirname,
    '../../../system/os-server/src/test-concurrency.ts'
  );
  const local = await $`printf %s $(bun ${cli} 2)`
    .env(localVerifyEnv({}))
    .quiet();
  expect(local.stdout.toString()).toBe('1');
  expect(testConcurrency({}, 2)).toBe(2);
  expect(testConcurrency({ CI: 'true' }, 2)).toBe(2);
  for (const path of ['apps/stack', 'platform/spec-languages/quint-server']) {
    const packageScripts = scriptsOf(
      join(import.meta.dirname, '../../../..', path, 'package.json')
    );
    expect(packageScripts['test']).toContain('test-concurrency.ts)');
  }
  expect(testConcurrency({})).toBe(20);
  expect(testConcurrency(localVerifyEnv({}))).toBe(1);
});

test('explicit concurrency lowers but never raises the existing test ceilings', () => {
  assertProperty(
    'explicit-test-concurrency',
    fc.property(fc.integer({ min: 1, max: 100 }), (count) => {
      expect(testConcurrency({ VERIFY_TEST_CONCURRENCY: String(count) })).toBe(
        Math.min(20, count)
      );
      expect(
        testConcurrency({ VERIFY_TEST_CONCURRENCY: String(count) }, 2)
      ).toBe(Math.min(2, count));
    })
  );
  for (const value of ['0', '-1', '1.5', 'Infinity', 'bad'])
    expect(() => testConcurrency({ VERIFY_TEST_CONCURRENCY: value })).toThrow(
      'positive integer'
    );
});
