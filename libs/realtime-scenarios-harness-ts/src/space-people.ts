import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@libs/permissions-shared-ts/permission-policy';
import { resolveSpaceRoles } from '@libs/permissions-shared-ts/space-roles';
import { present } from '@pkgs/assert-root-shared-ts/present';

export const HOST = 'alice';
export const GUESTS = ['bob', 'carol'] as const;

export type SpaceDevice = { readonly id: string; readonly person: string };

export const SPACE_DEVICES: readonly SpaceDevice[] = [
  { id: 'alice-phone', person: HOST },
  { id: 'bob-phone', person: 'bob' },
  { id: 'carol-phone', person: 'carol' },
  { id: 'alice-laptop', person: HOST },
  { id: 'bob-tablet', person: 'bob' },
  { id: 'alice-tablet', person: HOST },
];

export function devicesOf(person: string): readonly string[] {
  return SPACE_DEVICES.flatMap((device) =>
    device.person === person ? [device.id] : []
  );
}

export function personOf(device: string): string {
  return present(
    SPACE_DEVICES.find(({ id }) => id === device),
    `the owner of ${device}`
  ).person;
}

export type SpacePlace = 'host' | 'guest' | null;

export function grantsOf(place: SpacePlace): readonly string[] {
  if (place === null) return [PERMISSION.spacesJoin];
  const { roles } = DEFAULT_PERMISSION_POLICY;
  return resolveSpaceRoles(place)
    .flatMap((role) => [role, ...(roles[role]?.grants ?? [])])
    .flatMap((role) => roles[role]?.permissions ?? []);
}
