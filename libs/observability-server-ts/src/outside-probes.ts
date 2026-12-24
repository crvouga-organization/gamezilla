import { technicalName } from '@libs/product-identity-shared-ts/technical-names';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';
import { ATTR } from '@pkgs/observability-root-shared-ts/attributes';
import type { MetricContract } from '@pkgs/observability-root-shared-ts/metric-contract';
import type { ProbeCheck } from './probe-metrics';
import {
  PROBE_CERT_EXPIRY_METRIC,
  PROBE_CHECKS,
  PROBE_DIMENSION,
  PROBE_DURATION_METRIC,
  PROBE_SUCCESS_METRIC,
} from './probe-metrics';

export type ProbeTarget = {
  readonly probe: ProbeCheck;
  readonly url: string;
  readonly status: number;
  readonly body: string | null;
};

export function probeTargets(input: {
  readonly webHost: string;
  readonly apiHost: string;
  readonly brand: string;
  readonly run: string;
}): readonly ProbeTarget[] {
  assert.ok(input.webHost !== '' && input.apiHost !== '', 'probes need hosts');
  return [
    {
      probe: 'app-shell',
      url: `https://${input.webHost}/?sm-run=${encodeURIComponent(input.run)}`,
      status: 200,
      body: `<title>${input.brand}</title>`,
    },
    {
      probe: 'api-ready',
      url: `https://${input.apiHost}/api/health/ready`,
      status: 200,
      body: '"status":"pass"',
    },
    {
      probe: 'broker',
      url: `https://${input.apiHost}/api/pubsub/health`,
      status: 204,
      body: null,
    },
  ];
}

export type ProbeReading = {
  readonly probe: ProbeCheck;
  readonly success: boolean;
  readonly seconds: number;
  readonly certificateExpiry: number | null;
  readonly detail: string;
};

export type ProbePorts = {
  readonly http: HttpClient;
  readonly now: () => number;
  readonly certificateExpiry: (host: string) => Promise<number | null>;
};

function verdict(
  target: ProbeTarget,
  status: number,
  text: string
): { readonly success: boolean; readonly detail: string } {
  if (status !== target.status) {
    return {
      success: false,
      detail: `answered ${String(status)}, expected ${String(target.status)}`,
    };
  }
  if (target.body !== null && !text.includes(target.body)) {
    return { success: false, detail: `the answer lacks ${target.body}` };
  }
  return { success: true, detail: `answered ${String(status)}` };
}

async function answer(
  target: ProbeTarget,
  http: HttpClient
): Promise<{ readonly success: boolean; readonly detail: string }> {
  try {
    const response = await http.fetch(target.url, {
      method: 'GET',
      headers: { 'cache-control': 'no-cache' },
    });
    return verdict(target, response.status, await response.text());
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    return { success: false, detail: `did not answer (${reason})` };
  }
}

async function certificateOf(
  url: string,
  ports: ProbePorts
): Promise<number | null> {
  try {
    return await ports.certificateExpiry(new URL(url).hostname);
  } catch {
    return null;
  }
}

export async function runProbe(
  target: ProbeTarget,
  ports: ProbePorts
): Promise<ProbeReading> {
  const startedMs = ports.now();
  const outcome = await answer(target, ports.http);
  const seconds = Math.max(0, ports.now() - startedMs) / 1000;
  return {
    probe: target.probe,
    success: outcome.success,
    seconds,
    certificateExpiry: await certificateOf(target.url, ports),
    detail: outcome.detail,
  };
}

export const PROBE_SERVICE_NAME = technicalName(['outside-probes']);

type Reading = { readonly probe: ProbeCheck; readonly value: number };

function gaugeMetric(
  contract: MetricContract,
  readings: readonly Reading[],
  timeUnixNano: string
) {
  return {
    name: contract.name,
    description: contract.description,
    unit: contract.unit,
    gauge: {
      dataPoints: readings.map((reading) => ({
        attributes: [
          { key: PROBE_DIMENSION, value: { stringValue: reading.probe } },
        ],
        timeUnixNano,
        asDouble: reading.value,
      })),
    },
  };
}

function stringAttribute(key: string, value: string) {
  return { key, value: { stringValue: value } };
}

function probeMetrics(readings: readonly ProbeReading[], timeUnixNano: string) {
  const certificates = readings.flatMap((reading) =>
    reading.certificateExpiry === null
      ? []
      : [{ probe: reading.probe, value: reading.certificateExpiry }]
  );
  return [
    gaugeMetric(
      PROBE_SUCCESS_METRIC,
      readings.map((r) => ({ probe: r.probe, value: r.success ? 1 : 0 })),
      timeUnixNano
    ),
    gaugeMetric(
      PROBE_DURATION_METRIC,
      readings.map((r) => ({ probe: r.probe, value: r.seconds })),
      timeUnixNano
    ),
    ...(certificates.length === 0
      ? []
      : [gaugeMetric(PROBE_CERT_EXPIRY_METRIC, certificates, timeUnixNano)]),
  ];
}

export function probeDocument(input: {
  readonly readings: readonly ProbeReading[];
  readonly environment: string;
  readonly atMs: number;
  readonly version: string;
}): unknown {
  assert.inRange(
    input.readings.length,
    1,
    PROBE_CHECKS.length,
    'a probe run carries one reading per probe'
  );
  const timeUnixNano = `${String(Math.trunc(input.atMs))}000000`;
  return {
    resourceMetrics: [
      {
        resource: {
          attributes: [
            stringAttribute(ATTR.SERVICE_NAME, PROBE_SERVICE_NAME),
            stringAttribute(ATTR.SERVICE_VERSION, input.version),
            stringAttribute(
              ATTR.DEPLOYMENT_ENVIRONMENT_NAME,
              input.environment
            ),
          ],
        },
        scopeMetrics: [
          {
            scope: { name: PROBE_SERVICE_NAME },
            metrics: probeMetrics(input.readings, timeUnixNano),
          },
        ],
      },
    ],
  };
}
