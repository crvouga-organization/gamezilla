import { expect, test } from 'bun:test';
import { sloStubFileName, sloStubSource } from '@platform/openslo-shared/check';

test('a generated test keeps the spec context and replaces the OpenSLO extension once', () => {
  for (const extension of ['yaml', 'yml']) {
    expect(
      sloStubFileName(`billing/checkout_latency.openslo.${extension}`)
    ).toBe('billing-checkout-latency.openslo.test.ts');
  }
  expect(sloStubFileName('search/checkout_latency')).toBe(
    'search-checkout-latency.openslo.test.ts'
  );
});

test('a generated stub runs the objective spec with its context', () => {
  const source = sloStubSource({
    packageName: 'billing',
    specPath: 'billing/checkout_latency.openslo.yaml',
    specUri: 'billing/checkout_latency.openslo.yaml',
    entry: './steps',
    bridge: './bridge',
    reportDir: 'reports',
  });
  expect(source).toContain('import "./steps";');
  expect(source).toContain('import { runObjectiveSpec } from "./bridge";');
  expect(source).toContain(
    'runObjectiveSpec({ packageName: "billing", specPath: "billing/checkout_latency.openslo.yaml", specUri: "billing/checkout_latency.openslo.yaml", reportDir: "reports" });'
  );
  expect(source).not.toContain('environment');
});

test('a generated stub passes its environment when one is named', () => {
  const source = sloStubSource({
    packageName: 'billing',
    specPath: 'billing/checkout_latency.openslo.yaml',
    specUri: 'billing/checkout_latency.openslo.yaml',
    entry: './steps',
    bridge: './bridge',
    reportDir: 'reports',
    environment: 'staging',
  });
  expect(source).toContain(', environment: "staging"');
});
