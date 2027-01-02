import { assert } from '@platform/assert-shared/singleton';

export type TelemetrySignal = 'traces' | 'logs' | 'metrics';

const TELEMETRY_PREFIX = 'telemetry/';

const METRIC_ROLLUP_SIGNAL = 'metrics-hourly';

export const HOUR_MS = 3_600_000;

const MAX_WINDOW_HOURS = 24 * 400;

const ENVIRONMENT = /^[a-z0-9][a-z0-9-]{0,62}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

const SIGNAL_PATHS: Readonly<Record<string, TelemetrySignal>> = {
  '/v1/traces': 'traces',
  '/v1/logs': 'logs',
  '/v1/metrics': 'metrics',
};

export function assertTelemetryEnvironment(environment: string): void {
  assert.ok(
    ENVIRONMENT.test(environment),
    `telemetry environment must match ${ENVIRONMENT.source}, got "${environment}"`
  );
}

export function signalOfPath(pathname: string): TelemetrySignal | null {
  for (const [suffix, signal] of Object.entries(SIGNAL_PATHS)) {
    if (pathname.endsWith(suffix)) return signal;
  }
  return null;
}

function hourStart(atMs: number): number {
  assert.ok(Number.isFinite(atMs), 'telemetry time must be finite');
  return Math.floor(atMs / HOUR_MS) * HOUR_MS;
}

export function hoursCovering(fromMs: number, toMs: number): readonly number[] {
  assert.ok(fromMs <= toMs, 'telemetry window must not end before it starts');
  const first = hourStart(fromMs);
  const count = (hourStart(toMs) - first) / HOUR_MS + 1;
  assert.inRange(count, 1, MAX_WINDOW_HOURS, 'telemetry window is too long');
  return Array.from({ length: count }, (_, index) => first + index * HOUR_MS);
}

function hourPath(atMs: number): string {
  const date = new Date(hourStart(atMs));
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${String(date.getUTCFullYear())}/${pad(date.getUTCMonth() + 1)}/${pad(date.getUTCDate())}/${pad(date.getUTCHours())}`;
}

export function hourPrefix(
  environment: string,
  signal: TelemetrySignal,
  atMs: number
): string {
  assertTelemetryEnvironment(environment);
  return `${TELEMETRY_PREFIX}${environment}/${signal}/${hourPath(atMs)}/`;
}

export function rawKey(input: {
  readonly environment: string;
  readonly signal: TelemetrySignal;
  readonly atMs: number;
  readonly id: string;
}): string {
  assert.ok(ID.test(input.id), `telemetry object id must match ${ID.source}`);
  const ms = String(Math.floor(input.atMs)).padStart(13, '0');
  return `${hourPrefix(input.environment, input.signal, input.atMs)}${ms}-${input.id}.json`;
}

const RAW_KEY =
  /^telemetry\/[a-z0-9-]+\/(?:traces|logs|metrics)\/\d{4}\/\d{2}\/\d{2}\/\d{2}\/\d{13,}-[A-Za-z0-9_-]{1,64}\.json$/;

export function isRawDocumentKey(key: string): boolean {
  return RAW_KEY.test(key);
}

export function rollupKey(environment: string, atMs: number): string {
  assertTelemetryEnvironment(environment);
  return `${TELEMETRY_PREFIX}${environment}/${METRIC_ROLLUP_SIGNAL}/${hourPath(atMs)}.json`;
}
