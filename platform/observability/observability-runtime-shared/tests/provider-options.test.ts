import { expect, test } from 'bun:test';
import {
  AlwaysOffSampler,
  AlwaysOnSampler,
  ParentBasedSampler,
} from '@opentelemetry/sdk-trace-base';
import { createProviderConfig } from '@platform/observability-runtime-shared/provider-options';

const baseOptions = {
  serviceName: 'test-service',
  serviceVersion: '1.0.0',
  environment: 'local',
  buildSha: 'dev',
  registerGlobal: false,
} as const;

test('createProviderConfig defaults to AlwaysOnSampler when traceSampleRatio is omitted or 1', () => {
  expect(createProviderConfig(baseOptions, 'flush').sampler).toBeInstanceOf(
    AlwaysOnSampler
  );
  expect(
    createProviderConfig({ ...baseOptions, traceSampleRatio: 1 }, 'flush')
      .sampler
  ).toBeInstanceOf(AlwaysOnSampler);
});

test('createProviderConfig uses ParentBasedSampler with TraceIdRatioBasedSampler when traceSampleRatio < 1', () => {
  const sampler = createProviderConfig(
    { ...baseOptions, traceSampleRatio: 0.05 },
    'flush'
  ).sampler;
  expect(sampler).toBeInstanceOf(ParentBasedSampler);
  expect(sampler?.toString()).toContain('TraceIdRatioBased{0.05}');
});

test('createProviderConfig prefers an explicit sampler over traceSampleRatio', () => {
  const explicit = new AlwaysOffSampler();
  expect(
    createProviderConfig(
      { ...baseOptions, sampler: explicit, traceSampleRatio: 0.05 },
      'flush'
    ).sampler
  ).toBe(explicit);
});
