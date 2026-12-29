import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { MEMBERSHIP_THEMES } from '@product/permissions-shared/membership-themes';
import { requireInMutation } from '@product/permissions-shared/mutation-permission';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import * as z from 'zod';

const args = z.union([
  z.strictObject({ showMembershipBadge: z.boolean() }),
  z.strictObject({ profileTheme: z.enum(MEMBERSHIP_THEMES) }),
]);

export type UpdateProfileAppearanceInput = z.infer<typeof args>;

export const updateProfileAppearanceMutation = defineMutation({
  name: 'updateProfileAppearance',
  args,
  async run(ctx, change) {
    const id = ctx.env.actorId;
    if ('showMembershipBadge' in change) {
      if (change.showMembershipBadge) {
        await requireInMutation(ctx, PERMISSION.profileShowMembershipBadge);
      }
      await ctx.tx.run(sql`
        INSERT INTO profile_details (id, owner_id, show_membership_badge)
        VALUES (${id}, ${id}, ${change.showMembershipBadge})
        ON CONFLICT (owner_id) DO UPDATE SET
          show_membership_badge = EXCLUDED.show_membership_badge
        WHERE profile_details.deleted_at IS NULL
      `);
      return;
    }
    if (change.profileTheme !== 'default') {
      await requireInMutation(ctx, PERMISSION.profileApplyTheme);
    }
    await ctx.tx.run(sql`
      INSERT INTO profile_details (id, owner_id, profile_theme)
      VALUES (${id}, ${id}, ${change.profileTheme})
      ON CONFLICT (owner_id) DO UPDATE SET
        profile_theme = EXCLUDED.profile_theme
      WHERE profile_details.deleted_at IS NULL
    `);
  },
});
