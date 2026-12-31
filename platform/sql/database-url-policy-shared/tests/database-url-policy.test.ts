import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { assert } from '@platform/assert-shared/singleton';

import {
  assertDevelopmentWipeTarget,
  assertNonProdDatabaseUrl,
  assertNonProductionSecretsEnv,
  normalizeDatabaseUrlForCompare,
  productionDatabaseUrlTigerExceptionEnabled,
} from '@platform/database-url-policy-shared/database-url-policy';

function registerThrowingCrashHandlerForTests(): () => void {
  return assert.registerCrashHandler({
    priority: 5,
    match: () => true,
    crash(message, context) {
      const err = new Error(message);
      Object.assign(err, { context });
      throw err;
    },
  });
}

const crashHandlerScope: { dispose: () => void } = {
  dispose: () => undefined,
};
beforeAll(() => {
  crashHandlerScope.dispose = registerThrowingCrashHandlerForTests();
});
afterAll(() => {
  crashHandlerScope.dispose();
});

const DEV_URL =
  'postgres://dev_user:secret@dev-host.example.com:5432/postgres?sslmode=require';
const PROD_URL =
  'postgres://prod_user:other@prod-host.example.com:5432/postgres?sslmode=require';
const LOOPBACK_URL =
  'postgres://postgres:postgres@127.0.0.1:5432/postgres?sslmode=disable';

describe('normalizeDatabaseUrlForCompare', () => {
  test('strips username and password', () => {
    const a = normalizeDatabaseUrlForCompare(
      'postgres://user:pass@host.example.com:5432/db'
    );
    const b = normalizeDatabaseUrlForCompare(
      'postgres://other:secret@host.example.com:5432/db'
    );
    expect(a).toBe(b);
    expect(a).toContain('host.example.com');
    expect(a).not.toContain('pass');
  });
});

describe('assertNonProductionSecretsEnv', () => {
  const PRODUCTION = ['live', 'live-eu'] as const;

  test('accepts any environment the caller does not call production', () => {
    for (const env of ['dev', 'staging', 'preview-42']) {
      expect(() =>
        assertNonProductionSecretsEnv(env, PRODUCTION)
      ).not.toThrow();
    }
  });

  test('rejects every production environment', () => {
    for (const env of PRODUCTION) {
      expect(() => assertNonProductionSecretsEnv(env, PRODUCTION)).toThrow(
        /non-production secrets env/
      );
    }
  });

  test('rejects empty', () => {
    expect(() => assertNonProductionSecretsEnv('', PRODUCTION)).toThrow(
      /non-production secrets env/
    );
  });
});

describe('assertNonProdDatabaseUrl', () => {
  test('allows distinct dev URL when prod reference differs', async () => {
    await expect(
      assertNonProdDatabaseUrl(DEV_URL, {}, { productionUrls: [PROD_URL] })
    ).resolves.toBeUndefined();
  });

  test('blocks URL equal to prod reference', async () => {
    await expect(
      assertNonProdDatabaseUrl(PROD_URL, {}, { productionUrls: [PROD_URL] })
    ).rejects.toThrow(/matches a production/);
  });

  test('blocks URL equal to any of several production references', async () => {
    const OTHER_PROD =
      'postgres://u:p@prod-eu.example.com:5432/postgres?sslmode=require';
    await expect(
      assertNonProdDatabaseUrl(
        OTHER_PROD,
        {},
        { productionUrls: [PROD_URL, OTHER_PROD] }
      )
    ).rejects.toThrow(/matches a production/);
  });

  test('allows loopback (@platform/postgres-emulates-server)', async () => {
    await expect(
      assertNonProdDatabaseUrl(LOOPBACK_URL, {}, { productionUrls: [PROD_URL] })
    ).resolves.toBeUndefined();
  });

  test('escape hatch still skips remaining checks', async () => {
    const prev = process.env['ALLOW_PRODUCTION_DATABASE_URL'];
    process.env['ALLOW_PRODUCTION_DATABASE_URL'] = '1';
    try {
      expect(productionDatabaseUrlTigerExceptionEnabled()).toBe(true);
      await expect(
        assertNonProdDatabaseUrl(PROD_URL, {}, { productionUrls: [PROD_URL] })
      ).resolves.toBeUndefined();
    } finally {
      if (prev === undefined) {
        delete process.env['ALLOW_PRODUCTION_DATABASE_URL'];
      } else {
        process.env['ALLOW_PRODUCTION_DATABASE_URL'] = prev;
      }
    }
  });
});

const wipePolicy = {
  secretsEnv: 'dev',
  productionEnvs: ['prd'],
  productionUrl: PROD_URL,
  productionHostnames: ['protected.test'],
};
test('requires an independent production reference for every environment', () => {
  for (const productionUrl of [
    undefined,
    '  ',
    'https://host/db',
    'postgres://host',
  ]) {
    expect(() =>
      assertDevelopmentWipeTarget(DEV_URL, { ...wipePolicy, productionUrl })
    ).toThrow(/PRODUCTION_DATABASE_URL/);
  }
  for (const productionEnvs of [[], ['prd', 'other']]) {
    expect(() =>
      assertDevelopmentWipeTarget(DEV_URL, { ...wipePolicy, productionEnvs })
    ).toThrow(/independent URL/);
  }
});

test('comparison ignores credentials, query options, aliases and default ports', () => {
  const same =
    'postgresql://other@PROD-HOST.example.com./%70ostgres?password=hidden';
  expect(normalizeDatabaseUrlForCompare(same)).toBe(
    normalizeDatabaseUrlForCompare(PROD_URL)
  );
  expect(normalizeDatabaseUrlForCompare(same)).not.toContain('hidden');
  expect(() => assertDevelopmentWipeTarget(same, wipePolicy)).toThrow(
    /matches a production/
  );
  expect(() => assertDevelopmentWipeTarget(DEV_URL, wipePolicy)).not.toThrow();
});

test('cannot redirect a development connection or use a protected target', () => {
  expect(() =>
    assertDevelopmentWipeTarget(DEV_URL, { ...wipePolicy, secretsEnv: 'prd' })
  ).toThrow(/non-production/);
  expect(() =>
    assertDevelopmentWipeTarget('postgres://PROTECTED.test./db', wipePolicy)
  ).toThrow(/production-only/);
  for (const option of [
    'host',
    'hostaddr',
    'dbname',
    'port',
    'service',
    'database',
  ]) {
    expect(() =>
      assertDevelopmentWipeTarget(DEV_URL + '&' + option + '=other', wipePolicy)
    ).toThrow(/overrides/);
  }
});

test('the deployment exception never authorizes wiping a database', () => {
  const previous = process.env['ALLOW_PRODUCTION_DATABASE_URL'];
  process.env['ALLOW_PRODUCTION_DATABASE_URL'] = '1';
  try {
    expect(() => assertDevelopmentWipeTarget(DEV_URL, wipePolicy)).toThrow(
      /refuses/
    );
  } finally {
    if (previous === undefined)
      delete process.env['ALLOW_PRODUCTION_DATABASE_URL'];
    else process.env['ALLOW_PRODUCTION_DATABASE_URL'] = previous;
  }
});
