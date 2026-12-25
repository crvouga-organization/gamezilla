import { describe, expect, test } from 'bun:test';
import {
  is,
  not,
} from '@platform/observability-archive-shared/metric-selector';
import {
  EMITTED_METRICS,
  emittedMetric,
  environmentSelector,
} from '@product/infra-observability-server/emitted-metrics';

describe('the emitted metrics', () => {
  test('are named by their OpenTelemetry names', () => {
    const names = EMITTED_METRICS.map((m) => m.contract.name);
    for (const name of names) expect(name).toMatch(/^[a-z][a-z0-9_.]*$/);
    expect(names).toContain('synthetic.probe.success');
    expect(names).toContain('http.server.request.duration');
    expect(names.some((name) => name.startsWith('probe_'))).toBe(false);
  });

  test('are each declared once', () => {
    const names = EMITTED_METRICS.map((m) => m.contract.name);
    expect(new Set(names).size).toBe(names.length);
  });

  test('refuse a metric nobody emits', () => {
    expect(() => emittedMetric('http.server.errors')).toThrow(
      'no emitted metric named http.server.errors'
    );
  });

  test('let the heartbeat name any environment', () => {
    const heartbeat = emittedMetric('telemetry.pipeline.heartbeat');
    expect(heartbeat.openDimensions).toEqual(['deployment.environment.name']);
  });
});

describe('a question about one environment', () => {
  test('always selects that environment first', () => {
    expect(
      environmentSelector({
        metric: 'http.server.requests',
        environment: 'prd',
        where: [not('app.http.status_class', '5xx')],
      })
    ).toEqual({
      name: 'http.server.requests',
      where: [
        is('deployment.environment.name', 'prd'),
        not('app.http.status_class', '5xx'),
      ],
    });
  });

  test('fails loudly when it could never match', () => {
    expect(() =>
      environmentSelector({
        metric: 'http.server.requests',
        environment: 'prd',
        where: [is('app.http.status_class', '6xx')],
      })
    ).toThrow('app.http.status_class is never "6xx"');
    expect(() =>
      environmentSelector({
        metric: 'synthetic.probe.success',
        environment: 'prd',
        where: [is('job', 'app-shell-prd')],
      })
    ).toThrow('has no dimension job');
    expect(() =>
      environmentSelector({
        metric: 'http.server.requests',
        environment: ' ',
        where: [],
      })
    ).toThrow('needs an environment');
  });
});
