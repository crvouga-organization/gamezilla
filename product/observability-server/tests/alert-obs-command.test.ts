import { expect, test } from 'bun:test';
import { alertObsCommand } from '@product/observability-server/alert-obs-command';

const production = {
  SECRETS_ENV: 'prd',
  OBS_TEMPO_URL: 'https://tempo.example.test',
  OBS_TEMPO_USER: 'tenant',
  OBS_TEMPO_TOKEN: 'test-token',
};

test('Health queries use injected credentials and keep the production trace filter', () => {
  const args = ['slow', '--since', '3d', '--source', 'prod', '--json'];
  expect(alertObsCommand([...args, '--env', 'prd'], production)).toEqual({
    entry: 'platform/observability-cli-server/src/cli-io.ts',
    args,
    env: { ...production, NO_COLOR: '1', OBS_DEPLOYMENT_ENVIRONMENT: 'prd' },
  });
});

test('a query for a different environment still uses the environment-selecting wrapper', () => {
  const args = ['trace', 'f00', '--source', 'prod', '--env', 'dev', '--json'];
  expect(alertObsCommand(args, production)).toEqual({
    entry: 'product/secrets-server/scripts/obs.ts',
    args,
    env: { ...production, NO_COLOR: '1' },
  });
});
