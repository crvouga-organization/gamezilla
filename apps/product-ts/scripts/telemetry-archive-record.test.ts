import { expect, test } from 'bun:test';
import { recordMetricsDocument } from './telemetry-archive-record';

const http = { fetch: async () => new Response(null, { status: 500 }) };

test('a check sample is not recorded without the object store settings, naming each missing one', async () => {
  const outcome = await recordMetricsDocument({
    body: '{"resourceMetrics":[]}',
    environment: 'prd',
    settings: { S3_BUCKET: 'objects' },
    http,
    atMs: 1_790_000_000_000,
    id: 'sample-1',
  });
  expect(outcome).toEqual({
    recorded: false,
    reason:
      'S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_ENDPOINT, S3_REGION must be set for the telemetry archive',
  });
});

test('a check sample the object store refuses is reported as not recorded', async () => {
  const outcome = await recordMetricsDocument({
    body: '{"resourceMetrics":[]}',
    environment: 'prd',
    settings: {
      S3_ACCESS_KEY_ID: 'key',
      S3_SECRET_ACCESS_KEY: 'secret',
      S3_BUCKET: 'objects',
      S3_ENDPOINT: 'https://objects.example',
      S3_REGION: 'auto',
    },
    http,
    atMs: 1_790_000_000_000,
    id: 'sample-1',
  });
  expect(outcome.recorded).toBe(false);
});
