import { expect, test } from 'bun:test';
import {
  ALERT_QUERY_LAUNCHER,
  alertObsCommand,
} from '@product/infra-observability-server/alert-obs-command';

const production = {
  SECRETS_ENV: 'prd',
  S3_BUCKET: 'telemetry',
  S3_ENDPOINT: 'https://archive.example.test',
};

test('Health queries go through the launcher that reads the archive with the inherited settings', () => {
  const args = ['slow', '--since', '3d', '--source', 'prod', '--env', 'prd'];
  expect(alertObsCommand(args, production)).toEqual({
    entry: ALERT_QUERY_LAUNCHER,
    args,
    env: { ...production, NO_COLOR: '1' },
  });
});

test('a query for a different environment keeps its flag for the launcher to select', () => {
  const args = ['trace', 'f00', '--source', 'prod', '--env', 'dev', '--json'];
  const command = alertObsCommand(args, production);
  expect(command.entry).toBe(ALERT_QUERY_LAUNCHER);
  expect(command.args).toEqual(args);
  expect(Object.keys(command.env)).not.toContain('OBS_DEPLOYMENT_ENVIRONMENT');
});

test('the queries of one CI job share the documents they read, and a local run keeps none', () => {
  const job = { ...production, RUNNER_TEMP: '/job' };
  expect(alertObsCommand(['slow'], job).env).toEqual({
    ...job,
    NO_COLOR: '1',
    OBS_KEPT_DOCUMENTS_DIR: '/job/obs-documents',
  });
  expect(Object.keys(alertObsCommand(['slow'], production).env)).not.toContain(
    'OBS_KEPT_DOCUMENTS_DIR'
  );
});
