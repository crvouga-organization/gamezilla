import type { AppRole, SpacePresenceRole } from './permission-catalog';
import { PERMISSION, ROLE } from './permission-catalog';

export function resolveSpaceRoles(
  role: SpacePresenceRole | null,
  inControl = true
): readonly AppRole[] {
  if (role === 'host') return [inControl ? ROLE.spaceHost : ROLE.spaceMember];
  if (role === 'guest') return [ROLE.spaceMember];
  return [];
}

export function takesPartInSpace(grants: readonly string[]): boolean {
  return grants.includes(PERMISSION.spacesParticipate);
}

export function spaceRoomAdmits(grants: readonly string[]): boolean {
  return takesPartInSpace(grants) || grants.includes(PERMISSION.spacesJoin);
}

export async function leftWhileConnecting(
  admittedWith: readonly string[],
  readGrants: () => Promise<readonly string[] | null>
): Promise<boolean> {
  if (!takesPartInSpace(admittedWith)) return false;
  const grants = await readGrants();
  return grants !== null && !takesPartInSpace(grants);
}

export function matchRoomAdmits(grants: readonly string[]): boolean {
  return grants.includes(PERMISSION.gameMultiplayerWatch);
}
