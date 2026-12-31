import {
  type Decision,
  resolveUnlockRef,
} from '@platform/policy-shared/decision';
import type {
  PermissionPolicy,
  PolicyVersion,
  UnlockEntry,
} from '@platform/policy-shared/policy';
import { useClientConfig } from '@product/app-config-client/use-client-config';
import { ClientConfigKey } from '@product/app-config-shared/client-config-keys';
import { parsePermissionPolicy } from '@product/permissions-shared/parse-permission-policy';
import type {
  AppLimit,
  AppPolicyKey,
} from '@product/permissions-shared/permission-catalog';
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

export function createUnlockResolver(
  policy: Accessor<PolicyVersion>
): (decision: Decision) => UnlockEntry | undefined {
  return (decision) => {
    if (decision.unlockRef === undefined) return undefined;
    const entry = resolveUnlockRef(policy(), decision.unlockRef);
    if (
      (decision.reason === 'quota_exhausted' ||
        decision.reason === 'limit_reached') &&
      (entry?.ctaTarget === 'signup' || entry?.ctaTarget === 'billing')
    ) {
      return { ...entry, ctaTarget: 'usage' };
    }
    return entry;
  };
}

export function useUnlockEntry() {
  return createUnlockResolver(usePermissionPolicy(useClientConfig()));
}
