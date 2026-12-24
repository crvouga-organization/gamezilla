import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { metricPointsOf } from '@pkgs/observability-archive-shared-ts/otlp-metric-points';
import type { TelemetryStore } from '@pkgs/observability-archive-shared-ts/telemetry-archive';
import { writeTelemetryDocument } from '@pkgs/observability-archive-shared-ts/telemetry-archive';
import { ATTR } from '@pkgs/observability-root-shared-ts/attributes';

const ID_HEX_CHARS = 32;
const SHA256_BYTES = 32;

async function contentId(body: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', body);
  assert.inRange(
    hash.byteLength,
    SHA256_BYTES,
    SHA256_BYTES,
    'a SHA-256 digest is 32 bytes'
  );
  const digest = new Uint8Array(hash);
  return [...digest]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, ID_HEX_CHARS);
}

export type RecordedMetrics = {
  readonly key: string;
  readonly environment: string;
  readonly atMs: number;
  readonly points: number;
};

export async function recordMetricsDocument(
  store: TelemetryStore,
  document: unknown
): Promise<RecordedMetrics> {
  const points = metricPointsOf(document);
  assert.ok(points.length > 0, 'a metrics document must carry a data point');
  const environments = [
    ...new Set(
      points.map(
        (point) => point.attributes[ATTR.DEPLOYMENT_ENVIRONMENT_NAME] ?? ''
      )
    ),
  ];
  const [environment = ''] = environments;
  assert.ok(
    environments.length === 1 && environment !== '',
    `a metrics document must name exactly one ${ATTR.DEPLOYMENT_ENVIRONMENT_NAME}, got ${environments.join(', ') || 'none'}`
  );
  const atMs = Math.max(...points.map((point) => point.atMs));
  const body = new TextEncoder().encode(JSON.stringify(document));
  const key = await writeTelemetryDocument(store, {
    environment,
    signal: 'metrics',
    atMs,
    id: await contentId(body),
    body,
  });
  return { key, environment, atMs, points: points.length };
}
