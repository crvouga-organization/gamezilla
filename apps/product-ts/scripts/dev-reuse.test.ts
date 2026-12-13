import { expect, test } from 'bun:test';
import { matchesLaunch } from './dev-reuse-health';
import { DEVELOPMENT_PLAN as plan } from './development-readiness-fixture';

test('reuse requires the default stack and respects explicit ports', () => {
  expect(matchesLaunch(plan, undefined)).toBe(true);
  expect(matchesLaunch(plan, '5428')).toBe(true);
  expect(matchesLaunch(plan, '5800')).toBe(false);
  for (const override of [
    { productionDatabase: true },
    { frozenWeb: true },
    { testHooks: true },
    { keepData: false },
    { apiNodes: 1 },
  ]) {
    expect(
      matchesLaunch(
        { ...plan, options: { ...plan.options, ...override } },
        undefined
      )
    ).toBe(false);
  }
});

test('reuse rejects endpoints outside the planned loopback ports', () => {
  expect(
    matchesLaunch({ ...plan, webOrigin: 'http://example.org' }, undefined)
  ).toBe(false);
  expect(
    matchesLaunch({ ...plan, apiOrigin: 'http://127.0.0.1:1' }, undefined)
  ).toBe(false);
});
