import { describe, expect, test } from 'bun:test';
import { ObservabilitySecretName } from '@libs/observability-shared-ts/secret-names';

describe('observability secret names', () => {
  test('every name is unique, so no two secrets share one environment variable', () => {
    const names = Object.values(ObservabilitySecretName);
    expect(new Set(names).size).toBe(names.length);
  });

  test('the usage token the daily cost check reads has its own variable', () => {
    expect(ObservabilitySecretName.cloudflareAnalyticsToken).toBe(
      'CLOUDFLARE_ANALYTICS_TOKEN'
    );
  });
});
