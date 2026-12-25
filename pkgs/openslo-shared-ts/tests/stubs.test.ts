import { expect, test } from 'bun:test';
import { sloStubFileName } from '@pkgs/openslo-shared-ts/stubs';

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
