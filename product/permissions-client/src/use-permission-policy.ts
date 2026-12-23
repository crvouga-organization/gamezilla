import type { useClientConfig } from '@product/app-config-client/use-client-config';
import { ClientConfigKey } from '@product/app-config-shared/client-config-keys';
import { parsePermissionPolicy } from '@product/permissions-shared/parse-permission-policy';
import type {
  AppLimit,
  AppPolicyKey,
} from '@product/permissions-shared/permission-catalog';
import type { PermissionPolicy } from '@platform/permissions-shared/policy';
import { type Accessor, createMemo } from 'solid-js';

export function usePermissionPolicy({
  rows,
}: ReturnType<typeof useClientConfig>): Accessor<
  PermissionPolicy<AppPolicyKey, AppLimit>
> {
  return createMemo(() => {
    const row = rows().find(
      (candidate) =>
        candidate.id === ClientConfigKey.permissionPolicy &&
        candidate.deleted_at === null
    );
    return parsePermissionPolicy(row === undefined ? null : row.value);
  });
}
