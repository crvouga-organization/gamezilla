import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { accountAccessIdentity } from '@product/permissions-shared/access-facts';
import { decideGrantsForActor } from '@product/permissions-shared/decide-for-actor';
import {
  isMembershipTheme,
  type MembershipTheme,
} from '@product/permissions-shared/membership-themes';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';

export type ProfileAppearance = {
  readonly showMembershipBadge: boolean;
  readonly profileTheme: MembershipTheme;
};

export const DEFAULT_PROFILE_APPEARANCE: ProfileAppearance = {
  showMembershipBadge: false,
  profileTheme: 'default',
};

type Row = Readonly<Record<string, unknown>> | undefined;

export function savedProfileAppearance(row: Row): ProfileAppearance {
  const badge = row?.['show_membership_badge'];
  const theme = row?.['profile_theme'];
  return {
    showMembershipBadge: badge === true || badge === 1,
    profileTheme: isMembershipTheme(theme) ? theme : 'default',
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
  if (!saved.showMembershipBadge && saved.profileTheme === 'default') {
    return DEFAULT_PROFILE_APPEARANCE;
  }
  const nowMs = env.now().getTime();
  const grants = await decideGrantsForActor(db, {
    identity: userId === env.actorId ? env : accountAccessIdentity(userId),
    keys: [PERMISSION.profileShowMembershipBadge, PERMISSION.profileApplyTheme],
    nowMs,
    clientAtMs: nowMs,
  });
  return {
    showMembershipBadge:
      saved.showMembershipBadge &&
      grants.includes(PERMISSION.profileShowMembershipBadge),
    profileTheme: grants.includes(PERMISSION.profileApplyTheme)
      ? saved.profileTheme
      : 'default',
  };
}
