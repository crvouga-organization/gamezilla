import { expect, test } from 'bun:test';
import { assert } from '@platform/assert-shared/singleton';
import {
  DATABASE_URL,
  validateReadonlyDatabaseUrl,
} from '@product/infra-secrets-server/db-url';
import { LOCAL_SECRETS_ENV, secretsEnv } from '@product/infra-shared/envs';

const dev = 'postgres://local.test/development';
const production = 'postgresql://primary.test/application';

function validate(secretValue: string): Promise<void> {
  return validateReadonlyDatabaseUrl({
    env: secretsEnv(LOCAL_SECRETS_ENV),
    secretValue,
    secrets: new Map(),
  });
}

test('reading the active development URL does not count as checking production', async () => {
  const env = process.env;
  const saved = new Map(
    [
      'DATABASE_URL',
      'PRODUCTION_DATABASE_URL',
      'ALLOW_PRODUCTION_DATABASE_URL',
    ].map((key) => [key, env[key]] as const)
  );
  const dispose = assert.registerCrashHandler({
    priority: 5,
    match: () => true,
    crash(message) {
      throw new Error(message);
    },
  });
  try {
    env['DATABASE_URL'] = dev;
    env['PRODUCTION_DATABASE_URL'] = production;
    delete env['ALLOW_PRODUCTION_DATABASE_URL'];
    await expect(validate(dev)).resolves.toBeUndefined();
    await expect(
      validate('postgres://primary.test:5432/application?sslmode=require')
    ).rejects.toThrow(/matches a production/);
  } finally {
    dispose();
    for (const [key, value] of saved) {
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
  }
});

test('the delivery credential never enters the Worker secret bundle', () => {
  expect(DATABASE_URL.pushToApiWorker).toBe(false);
});
