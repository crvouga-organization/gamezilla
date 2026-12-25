import { assertNonProdDatabaseUrlForTooling as assertToolingNonProd } from '@platform/database-url-policy-server/database-url-policy-tooling';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import { PRODUCT_CONFIG } from '@product/infra-storage-shared/product-config';

const REPO_ROOT = findWorkspaceRoot(import.meta.dirname);

const policyOptions = {
  productionHostnames: PRODUCT_CONFIG.postgres.productionHostnames,
} as const;

export async function assertNonProdDatabaseUrlForTooling(
  url: string,
  productionEnvs: readonly string[],
  context: Record<string, unknown> = {}
): Promise<void> {
  await assertToolingNonProd(
    url,
    {
      repoRoot: REPO_ROOT,
      fetchFn: (input, init) => createGlobalHttpClient().fetch(input, init),
      productionEnvs,
    },
    context,
    policyOptions
  );
}
