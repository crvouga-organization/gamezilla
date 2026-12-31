import { useDecision } from '@product/permissions-client/use-can';
import type { AppPermission } from '@product/permissions-shared/permission-catalog';
import { useSpacePermissionScope } from './use-space-can';

export function useSpaceDecision(
  spaceId: () => string,
  permission: AppPermission
) {
  const { scope } = useSpacePermissionScope(spaceId);
  return useDecision(permission, scope);
}
