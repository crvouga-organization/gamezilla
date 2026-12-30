import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { accountAccessIdentity } from '@product/permissions-shared/access-facts';
import {
  type AppearanceTheme,
  isAppearanceTheme,
} from '@product/permissions-shared/appearance-themes';
import { decideGrantsForActor } from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';

export type ProfileAppearance = {
  readonly showBadge: boolean;
  readonly profileTheme: AppearanceTheme;
};

export const DEFAULT_PROFILE_APPEARANCE: ProfileAppearance = {
  showBadge: false,
  profileTheme: 'default',
};

type Row = Readonly<Record<string, unknown>> | undefined;

export function savedProfileAppearance(row: Row): ProfileAppearance {
  const badge = row?.['show_badge'];
  const theme = row?.['profile_theme'];
  return {
    showBadge: badge === true || badge === 1,
    profileTheme: isAppearanceTheme(theme) ? theme : 'default',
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
  if (!saved.showBadge && saved.profileTheme === 'default') {
    return DEFAULT_PROFILE_APPEARANCE;
  }
  const nowMs = env.now().getTime();
  const grants = await decideGrantsForActor(db, {
    identity: userId === env.actorId ? env : accountAccessIdentity(userId),
    keys: [PERMISSION.profileShowBadge, PERMISSION.profileApplyTheme],
    nowMs,
    clientAtMs: nowMs,
  });
  return {
    showBadge: saved.showBadge && grants.includes(PERMISSION.profileShowBadge),
    profileTheme: grants.includes(PERMISSION.profileApplyTheme)
      ? saved.profileTheme
      : 'default',
  };
}
