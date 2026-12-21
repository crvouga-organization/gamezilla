import { expect, test } from 'bun:test';
import {
  reportQuery,
  reportsHeard,
} from '@libs/observability-server-ts/report-probes';
import type { PrometheusClient } from '@pkgs/observability-root-shared-ts/prometheus';

function backend(answers: Readonly<Record<string, number>>) {
  const asked: string[] = [];
  const client: PrometheusClient = {
    instant(query) {
      return new Promise((resolve) => {
        asked.push(query);
        const value = answers[query];
        resolve(value === undefined ? [] : [{ labels: {}, value }]);
      });
    },
    series() {
      return Promise.reject(new Error('not asked'));
    },
  };
  return { client, asked };
}

test('asks for the series each source stored in one environment over a day', () => {
  expect(reportQuery('devices', 'prd')).toBe(
    'count(count_over_time(app_experience_target_total{deployment_environment_name="prd"}[1d]))'
  );
  expect(reportQuery('background', 'prd')).toBe(
    'count(count_over_time(outbox_drain_runs_total{deployment_environment_name="prd"}[1d]))'
  );
});

test('counts what reported, and nothing when the backend matched no series', async () => {
  const { client } = backend({ [reportQuery('devices', 'prd')]: 42 });
  expect(
    await reportsHeard({
      client,
      source: 'devices',
      environment: 'prd',
      atMs: 0,
    })
  ).toBe(42);
  expect(
    await reportsHeard({
      client,
      source: 'background',
      environment: 'prd',
      atMs: 0,
    })
  ).toBe(0);
});
