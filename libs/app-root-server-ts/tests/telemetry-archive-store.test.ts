import { expect, test } from 'bun:test';
import {
  missingTelemetryArchiveSettings,
  telemetryArchiveStore,
} from '@libs/app-root-server-ts/telemetry-archive-store';

const http = { fetch: async () => new Response(null, { status: 500 }) };

test('the telemetry archive needs every object store setting', () => {
  expect(missingTelemetryArchiveSettings({ S3_BUCKET: 'b' })).toEqual([
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
    'S3_ENDPOINT',
    'S3_REGION',
  ]);
  expect(telemetryArchiveStore({ S3_BUCKET: 'b' }, http)).toBeNull();
  expect(
    telemetryArchiveStore(
      {
        S3_ACCESS_KEY_ID: 'a',
        S3_SECRET_ACCESS_KEY: 's',
        S3_BUCKET: 'b',
        S3_ENDPOINT: 'https://example.test',
        S3_REGION: 'auto',
      },
      http
    )
  ).not.toBeNull();
});
