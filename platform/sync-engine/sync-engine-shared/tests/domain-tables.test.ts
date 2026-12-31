import { expect, test } from 'bun:test';
import { assertDomainTablesAvoidFrameworkNames } from '@platform/sync-engine-shared/assert-domain-tables';
import {
  FRAMEWORK_CACHE_TABLE_NAMES,
  FRAMEWORK_DURABLE_TABLE_NAMES,
  FRAMEWORK_TABLE_NAMES,
} from '@platform/sync-engine-shared/framework-server-ddl';

test('domain tables that avoid framework names pass', () => {
  expect(() =>
    assertDomainTablesAvoidFrameworkNames(['notes', 'profiles'])
  ).not.toThrow();
});

test('a local_ prefix is forbidden', () => {
  expect(() => assertDomainTablesAvoidFrameworkNames(['local_notes'])).toThrow(
    'local_ prefix forbidden'
  );
});

test('a framework table listed as a domain table is rejected', () => {
  const reserved = FRAMEWORK_TABLE_NAMES.find((name) => name.length > 0);
  expect(reserved).toBeDefined();
  if (reserved === undefined) return;
  expect(() => assertDomainTablesAvoidFrameworkNames([reserved])).toThrow(
    'framework table listed as domain'
  );
});

test('durable and cache framework tables never overlap', () => {
  expect(
    FRAMEWORK_DURABLE_TABLE_NAMES.filter((name) =>
      FRAMEWORK_CACHE_TABLE_NAMES.includes(name)
    )
  ).toEqual([]);
});
