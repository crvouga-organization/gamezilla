import { assertNonProdDatabaseUrlForTooling as assertToolingNonProd } from '@platform/database-url-policy-server/database-url-policy-tooling';
import { PRODUCT_CONFIG } from '@product/infra-storage-shared/product-config';

export async function assertNonProdDatabaseUrlForTooling(
  url: string,
  context: Record<string, unknown> = {}
): Promise<void> {
  await assertToolingNonProd(url, context, {
    productionHostnames: PRODUCT_CONFIG.postgres.productionHostnames,
  });
}
