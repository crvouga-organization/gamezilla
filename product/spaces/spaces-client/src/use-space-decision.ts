import { useDecision } from '@product/permissions-client/use-can';
import type { AppPermission } from '@product/permissions-shared/permission-catalog';
import { useSpacePresence } from './public-use-space-presence';

export function useSpaceDecision(
  spaceId: () => string,
  permission: AppPermission
) {
  const presence = useSpacePresence(spaceId);
  return useDecision(permission, () => {
    const current = presence();
    return { spacePresence: current.status === 'active' ? current.role : null };
  });
}
