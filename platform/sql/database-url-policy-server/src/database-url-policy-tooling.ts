// @io-wall-ok environment
import type { DatabaseUrlPolicyOptions } from '@platform/database-url-policy-shared/database-url-policy';
import { assertNonProdDatabaseUrl } from '@platform/database-url-policy-shared/database-url-policy';

export async function assertNonProdDatabaseUrlForTooling(
  url: string,
  context: Record<string, unknown> = {},
  options?: DatabaseUrlPolicyOptions
): Promise<void> {
  const reference = process.env['PRODUCTION_DATABASE_URL']?.trim() ?? '';
  await assertNonProdDatabaseUrl(url, context, {
    ...options,
    productionUrls: reference.length > 0 ? [reference] : [],
  });
}
