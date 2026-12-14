import { useCan } from '@libs/permissions-client-ts/use-can';
import { usePermissionInputs } from '@libs/permissions-client-ts/use-permission-subject';
import type {
  AppPermission,
  PERMISSION,
} from '@libs/permissions-shared-ts/permission-catalog';
import { decide } from '@pkgs/permissions-shared-ts/decision';
import { type Accessor, createMemo } from 'solid-js';

import { useSpacePresence } from './public-use-space-presence';
import { useSpaceAdmissionsInFlight } from './space-admissions-in-flight';

type Viewer = {
  readonly known: boolean;
  readonly role: 'host' | 'guest' | null;
};

function useSpaceViewer(spaceId: string | Accessor<string>) {
  const presence = useSpacePresence(spaceId);
  const admissions = useSpaceAdmissionsInFlight();
  const viewer = (): Viewer => {
    const current = presence();
    if (current.status !== 'loading')
      return { known: true, role: current.role };
    const id = typeof spaceId === 'string' ? spaceId : spaceId();
    return admissions?.startedHere(id) === true
      ? { known: true, role: 'host' }
      : { known: false, role: null };
  };
  return { presence, viewer };
}

type SpaceGrant =
  | Extract<AppPermission, `spaces:${string}`>
  | typeof PERMISSION.gameSessionConfigure;

export function useSpaceAccess(spaceId: string | Accessor<string>) {
  const { presence, viewer } = useSpaceViewer(spaceId);
  const { policy, subject } = usePermissionInputs(() => ({
    spacePresence: viewer().role,
  }));
  return {
    presence,
    roleKnown: () => viewer().known,
    can: (key: SpaceGrant) =>
      createMemo(() => decide(policy(), subject(), key).allowed),
  };
}

export function useSpaceCan(
  spaceId: string | Accessor<string>,
  permission: AppPermission
): Accessor<boolean> {
  const { viewer } = useSpaceViewer(spaceId);
  return useCan(permission, () => ({ spacePresence: viewer().role }));
}
