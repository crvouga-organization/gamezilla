import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { accountAccessIdentity } from '@product/permissions-shared/access-facts';
import { decideGrantsForActor } from '@product/permissions-shared/decide-for-actor';
import {
  type DinosaurLook,
  dinosaurLook,
  NEUTRAL_DINOSAUR,
} from '@product/permissions-shared/dinosaur';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import * as z from 'zod';

import type { AvatarConfig } from './avatar-config';

export function dinosaurFromAvatar(config: AvatarConfig | null): DinosaurLook {
  if (config?.style !== 'dinosaur') return NEUTRAL_DINOSAUR;
  return dinosaurLook.safeParse(config.options).data ?? NEUTRAL_DINOSAUR;
}

export const petName = z
  .string()
  .trim()
  .min(1)
  .max(20)
  .regex(/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} '-]*$/u);
export const profilePet = z.strictObject({
  name: petName,
  look: dinosaurLook,
  shared: z.boolean(),
});
export type ProfilePet = z.infer<typeof profilePet>;

function readPet(value: unknown): ProfilePet | null {
  if (typeof value !== 'string') return null;
  try {
    return profilePet.safeParse(JSON.parse(value)).data ?? null;
  } catch {
    return null;
  }
}

export type ProfileAppearance = {
  readonly showBadge: boolean;
  readonly pet: ProfilePet | null;
};

export const DEFAULT_PROFILE_APPEARANCE: ProfileAppearance = {
  showBadge: false,
  pet: null,
};

type Row = Readonly<Record<string, unknown>> | undefined;

export function savedProfileAppearance(row: Row): ProfileAppearance {
  const badge = row?.['show_badge'];
  return {
    showBadge: badge === true || badge === 1,
    pet: readPet(row?.['profile_pet']),
  };
}

export async function effectiveProfileAppearance(
  { db, env }: Pick<QueryCtx, 'db' | 'env'>,
  userId: string,
  row: Row
): Promise<ProfileAppearance> {
  if (row?.['created_at'] == null) {
    return DEFAULT_PROFILE_APPEARANCE;
  }
  const saved = savedProfileAppearance(row);
  if (!saved.showBadge && !saved.pet?.shared) {
    return DEFAULT_PROFILE_APPEARANCE;
  }
  const nowMs = env.now().getTime();
  const grants = await decideGrantsForActor(db, {
    identity: userId === env.actorId ? env : accountAccessIdentity(userId),
    keys: [PERMISSION.profileShowBadge, PERMISSION.profileCustomizePet],
    nowMs,
    clientAtMs: nowMs,
  });
  return {
    showBadge: saved.showBadge && grants.includes(PERMISSION.profileShowBadge),
    pet:
      saved.pet?.shared && grants.includes(PERMISSION.profileCustomizePet)
        ? saved.pet
        : null,
  };
}
