import { describe, expect, test } from 'bun:test';
import { ObservabilitySecretName } from '@product/infra-observability-shared/secret-names';

describe('observability secret names', () => {
  test('no two secrets share one environment variable', () => {
    const names = Object.values(ObservabilitySecretName);
    expect(new Set(names).size).toBe(names.length);
  });

  test('the usage token the daily cost check reads has its own variable', () => {
    expect(ObservabilitySecretName.cloudflareAnalyticsToken).toBe(
      'CLOUDFLARE_ANALYTICS_TOKEN'
    );
  });
});
