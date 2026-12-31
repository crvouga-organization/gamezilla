import { describe, expect, test } from 'bun:test';
import {
  ConfigurationError,
  DEPLOYMENT_PROTECTION_BINDING,
  postgresConnectionString,
  readDeploymentProtection,
  readOptionalDatabaseUrlOverride,
} from '@product/app-root-shared/env';

describe('readDeploymentProtection', () => {
  test('a Worker with no rendered protection is standard (local runs)', () => {
    expect(readDeploymentProtection({})).toBe('standard');
    expect(readDeploymentProtection({ DEPLOYMENT_PROTECTION: '  ' })).toBe(
      'standard'
    );
  });

  test('reads what the env file rendered, never an env name', () => {
    expect(
      readDeploymentProtection({
        [DEPLOYMENT_PROTECTION_BINDING]: 'production',
      })
    ).toBe('production');
    expect(
      readDeploymentProtection({ [DEPLOYMENT_PROTECTION_BINDING]: 'standard' })
    ).toBe('standard');
  });

  test('anything else is a misconfiguration, not a silent default', () => {
    for (const bad of ['prd', 'dev', 'Production']) {
      expect(() =>
        readDeploymentProtection({ DEPLOYMENT_PROTECTION: bad })
      ).toThrow(ConfigurationError);
    }
  });
});

test('production uses only Hyperdrive, even with a stale deployment secret', () => {
  const old = { DEPLOYMENT_PROTECTION: 'production', DATABASE_URL: 'stale' };
  expect(() => readOptionalDatabaseUrlOverride(old)).toThrow(
    ConfigurationError
  );
  expect(() => postgresConnectionString(old, 'fallback')).toThrow(
    ConfigurationError
  );
  const env = { ...old, HYPERDRIVE: { connectionString: 'runtime' } };
  expect(readOptionalDatabaseUrlOverride(env)).toBe('runtime');
  expect(postgresConnectionString(env, 'fallback')).toBe('runtime');
  expect(readOptionalDatabaseUrlOverride({ DATABASE_URL: 'local' })).toBe(
    'local'
  );
});
