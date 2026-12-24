import type { ProductHarness } from '@product/test-world-harness/harness';
import { ProfileReadRepository } from '@product/profile-shared/read-profile';

export function profileVisibleToPeople(s: ProductHarness, accountId: string) {
  return new ProfileReadRepository(s.harness.serverSql.sqlClient).readCardById(
    accountId
  );
}
