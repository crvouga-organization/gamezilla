import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import {
  type MutationCtx,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import {
  LANGUAGE_CHOICES,
  type LanguageChoice,
} from '@product/app-module-shared/language';
import { userTextArg } from '@product/moderation-shared/moderated-args';
import { requireInMutation } from '@product/permissions-shared/mutation-permission';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import * as z from 'zod';
import { petName, profilePet } from './profile-appearance';

const MAX_BOARD_CHOICES_LENGTH = 4096;

const args = z.union([
  z.strictObject({ language: z.enum(LANGUAGE_CHOICES) }),
  z.strictObject({
    board: z.union([
      z.strictObject({
        key: z
          .string()
          .max(72)
          .regex(/^[a-z][a-z0-9-]*:(theme|pieces|confirmation)$/),
        value: z
          .string()
          .max(64)
          .regex(/^[a-z][a-z0-9-]*$/),
      }),
      z.strictObject({
        key: z.enum([
          'chess:premoves',
          'chess:legal-moves',
          'chess:last-move',
          'sound:muted',
        ]),
        value: z.enum(['on', 'off']),
      }),
      z.strictObject({
        key: z.literal('sound:volume'),
        value: z.string().regex(/^(?:0|[1-9][0-9]?|100)$/),
      }),
    ]),
  }),
  z.strictObject({ showBadge: z.boolean() }),
  z.strictObject({
    pet: profilePet
      .extend({ name: userTextArg('username', petName) })
      .nullable(),
  }),
]);

export type UpdateProfileAppearanceInput = z.infer<typeof args>;

async function saveLanguage(ctx: MutationCtx, language: LanguageChoice) {
  const id = ctx.env.actorId;
  const languages =
    language === 'device' ? null : JSON.stringify({ ui: language });
  await ctx.tx.run(sql`
    INSERT INTO profile_details (id, owner_id, languages)
    VALUES (${id}, ${id}, ${languages})
    ON CONFLICT (owner_id) DO UPDATE SET
      languages = EXCLUDED.languages
    WHERE profile_details.deleted_at IS NULL
  `);
}

export const updateProfileAppearanceMutation = defineMutation({
  name: 'updateProfileAppearance',
  args,
  async run(ctx, change) {
    if ('language' in change) return saveLanguage(ctx, change.language);
    const id = ctx.env.actorId;
    if ('board' in change) {
      const patch = JSON.stringify({ [change.board.key]: change.board.value });
      const [saved] = await ctx.tx.query(sql<{ profile_theme: string }>`
        INSERT INTO profile_details (id, owner_id, profile_theme)
        VALUES (${id}, ${id}, ${patch})
        ON CONFLICT (owner_id) DO UPDATE SET profile_theme = json_patch(
          CASE WHEN json_valid(profile_details.profile_theme)
            THEN CASE WHEN json_type(profile_details.profile_theme) = 'object'
              THEN profile_details.profile_theme ELSE '{}' END
            ELSE '{}' END,
          EXCLUDED.profile_theme
        )
        WHERE profile_details.deleted_at IS NULL
        RETURNING profile_theme
      `);
      if (!saved || saved.profile_theme.length > MAX_BOARD_CHOICES_LENGTH)
        throw new MutationError(
          'BOARD_CHOICE_NOT_SAVED',
          'Could not save this board choice.'
        );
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
