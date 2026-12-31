import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { LANGUAGE_CHOICES } from '@product/app-module-shared/language';
import { userTextArg } from '@product/moderation-shared/moderated-args';
import { requireInMutation } from '@product/permissions-shared/mutation-permission';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import * as z from 'zod';
import { petName, profilePet } from './profile-appearance';

const args = z.union([
  z.strictObject({ language: z.enum(LANGUAGE_CHOICES) }),
  z.strictObject({ showBadge: z.boolean() }),
  z.strictObject({
    pet: profilePet
      .extend({ name: userTextArg('username', petName) })
      .nullable(),
  }),
]);

export type UpdateProfileAppearanceInput = z.infer<typeof args>;

export const updateProfileAppearanceMutation = defineMutation({
  name: 'updateProfileAppearance',
  args,
  async run(ctx, change) {
    const id = ctx.env.actorId;
    if ('language' in change) {
      const languages =
        change.language === 'device'
          ? null
          : JSON.stringify({ ui: change.language });
      await ctx.tx.run(sql`
        INSERT INTO profile_details (id, owner_id, languages)
        VALUES (${id}, ${id}, ${languages})
        ON CONFLICT (owner_id) DO UPDATE SET
          languages = EXCLUDED.languages
        WHERE profile_details.deleted_at IS NULL
      `);
      return;
    }
    if ('showBadge' in change) {
      if (change.showBadge) {
        await requireInMutation(ctx, PERMISSION.profileShowBadge);
      }
      await ctx.tx.run(sql`
        INSERT INTO profile_details (id, owner_id, show_badge)
        VALUES (${id}, ${id}, ${change.showBadge})
        ON CONFLICT (owner_id) DO UPDATE SET
          show_badge = EXCLUDED.show_badge
        WHERE profile_details.deleted_at IS NULL
      `);
      return;
    }
    if (change.pet !== null) {
      await requireInMutation(ctx, PERMISSION.profileCustomizePet);
    }
    const avatar = change.pet?.shared
      ? JSON.stringify({
          style: 'dinosaur',
          seed: '',
          options: change.pet.look,
        })
      : null;
    await ctx.tx.run(
      sql`UPDATE profile SET avatar_config = ${avatar} WHERE id = ${id}`
    );
    await ctx.tx.run(sql`
      INSERT INTO profile_details (id, owner_id, profile_pet)
      VALUES (${id}, ${id}, ${change.pet === null ? null : JSON.stringify(change.pet)})
      ON CONFLICT (owner_id) DO UPDATE SET
        profile_pet = EXCLUDED.profile_pet
      WHERE profile_details.deleted_at IS NULL
    `);
  },
});
