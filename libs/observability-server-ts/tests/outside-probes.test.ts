import { describe, expect, test } from 'bun:test';
import { recordMetricsDocument } from '@libs/observability-server-ts/metric-records';
import type { ProbePorts } from '@libs/observability-server-ts/outside-probes';
import {
  probeDocument,
  probeTargets,
  runProbe,
} from '@libs/observability-server-ts/outside-probes';
import { metricMeasures } from '@libs/observability-server-ts/slo-live';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { createArchiveMetricSource } from '@pkgs/observability-root-shared-ts/metric-archive';
import { metricPointsOf } from '@pkgs/observability-root-shared-ts/otlp-metric-points';

const NOW = Date.UTC(2026, 11, 20, 12, 0, 30);
const TARGETS = probeTargets({
  webHost: 'www.example.test',
  apiHost: 'api.example.test',
  brand: 'Example',
  run: String(NOW),
});

type Answer = { readonly status: number; readonly body: string };

function ports(
  answers: Readonly<Record<string, Answer | Error>>,
  certificate: number | null = 1_800_000_000
): ProbePorts & { readonly asked: string[] } {
  let clock = NOW;
  const asked: string[] = [];
  return {
    asked,
    now: () => clock,
    certificateExpiry: async () => certificate,
    http: {
      fetch: async (input) => {
        const url = String(input);
        asked.push(url);
        clock += 120;
        const answer = answers[new URL(url).pathname];
        if (answer === undefined || answer instanceof Error)
          throw answer ?? new Error(`unexpected ${url}`);
        return new Response(answer.status === 204 ? null : answer.body, {
          status: answer.status,
        });
      },
    },
  };
}

const HEALTHY: Readonly<Record<string, Answer>> = {
  '/': { status: 200, body: '<html><title>Example</title></html>' },
  '/api/health/ready': { status: 200, body: '{"status":"pass"}' },
  '/api/pubsub/health': { status: 204, body: '' },
};

async function runAll(p: ProbePorts) {
  const out = [];
  for (const target of TARGETS) out.push(await runProbe(target, p));
  return out;
}

describe('the outside probes', () => {
  test('check the app shell, the API and the broker, busting caches for the shell', () => {
    expect(TARGETS.map((t) => [t.probe, t.url, t.status])).toEqual([
      ['app-shell', `https://www.example.test/?sm-run=${String(NOW)}`, 200],
      ['api-ready', 'https://api.example.test/api/health/ready', 200],
      ['broker', 'https://api.example.test/api/pubsub/health', 204],
    ]);
  });

  test('pass when each answer has its status and body, timed in seconds', async () => {
    const readings = await runAll(ports(HEALTHY));
    expect(readings.map((r) => [r.probe, r.success, r.seconds])).toEqual([
      ['app-shell', true, 0.12],
      ['api-ready', true, 0.12],
      ['broker', true, 0.12],
    ]);
    expect(readings[0]?.certificateExpiry).toBe(1_800_000_000);
  });

  test('fail on a wrong status, a missing body, or no answer at all', async () => {
    const readings = await runAll(
      ports({
        '/': { status: 200, body: '<title>Someone else</title>' },
        '/api/health/ready': { status: 503, body: '{"status":"fail"}' },
        '/api/pubsub/health': new Error('The operation timed out'),
      })
    );
    expect(readings.map((r) => [r.success, r.detail])).toEqual([
      [false, 'the answer lacks <title>Example</title>'],
      [false, 'answered 503, expected 200'],
      [false, 'did not answer (The operation timed out)'],
    ]);
  });
});

describe('the outside probe records', () => {
  test('write one metrics document per run that the objectives read back', async () => {
    const store = new ObjectStoreImplInMemory();
    const readings = await runAll(ports(HEALTHY));
    const document = probeDocument({
      readings,
      environment: 'prd',
      atMs: NOW,
      version: 'abc',
    });
    const points = metricPointsOf(document);
    expect(points.map((p) => [p.name, p.attributes['app.probe']])).toEqual([
      ['synthetic.probe.success', 'app-shell'],
      ['synthetic.probe.success', 'api-ready'],
      ['synthetic.probe.success', 'broker'],
      ['synthetic.probe.duration', 'app-shell'],
      ['synthetic.probe.duration', 'api-ready'],
      ['synthetic.probe.duration', 'broker'],
      ['synthetic.probe.certificate.expiry', 'app-shell'],
      ['synthetic.probe.certificate.expiry', 'api-ready'],
      ['synthetic.probe.certificate.expiry', 'broker'],
    ]);
    for (const point of points)
      expect(point.attributes['deployment.environment.name']).toBe('prd');
    const recorded = await recordMetricsDocument(store, document);
    expect(recorded.key).toStartWith('telemetry/prd/metrics/2026/12/20/12/');
    expect(await store.listKeys('telemetry/prd/metrics/')).toHaveLength(1);
    const source = createArchiveMetricSource({
      store,
      environment: 'prd',
      now: () => NOW,
      compact: false,
    });
    const measure = metricMeasures({
      source,
      environment: 'prd',
      slis: ['outside-pings-answered'],
    })['outside-pings-answered'];
    expect(
      await measure?.({ nowMs: NOW, startMs: NOW - 3_600_000, endMs: NOW })
    ).toEqual({ kind: 'events', events: [{ atMs: NOW, good: true }] });
  });
});

describe('the outside probe documents', () => {
  test('leave the certificate out when it cannot be read, so its alerts never fire on nothing', async () => {
    const readings = await runAll(ports(HEALTHY, null));
    const names = metricPointsOf(
      probeDocument({ readings, environment: 'prd', atMs: NOW, version: 'x' })
    ).map((p) => p.name);
    expect(names).not.toContain('synthetic.probe.certificate.expiry');
  });

  test('refuse a document that names no environment or several', async () => {
    const store = new ObjectStoreImplInMemory();
    const readings = await runAll(ports(HEALTHY));
    const text = (environment: string) =>
      JSON.stringify(
        probeDocument({ readings, environment, atMs: NOW, version: 'x' })
      );
    const mixed = JSON.parse(
      `{"resourceMetrics":[${text('prd').slice(20, -2)},${text('dev').slice(20, -2)}]}`
    );
    await expect(recordMetricsDocument(store, mixed)).rejects.toThrow(
      'exactly one deployment.environment.name'
    );
  });
});
