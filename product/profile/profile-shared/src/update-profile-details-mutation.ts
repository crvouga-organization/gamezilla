import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { userTextArg } from '@product/moderation-shared/moderated-args';
import * as z from 'zod';
import { isTimeZone, playStyleSchema } from './social-types';

const emptyAsNull = (v: string | null | undefined) =>
  v === undefined || v === null || v === '' ? null : v;

const optionalPlace = userTextArg('placeName', z.string().trim().max(80))
  .nullable()
  .optional()
  .transform(emptyAsNull);

const updateProfileDetailsArgs = z.object({
  city: optionalPlace,
  region: optionalPlace,
  country: optionalPlace,
  timezone: z
    .string()
    .nullable()
    .optional()
    .transform((v) => (isTimeZone(v) ? v : null)),
  latitudeMicros: z
    .number()
    .int()
    .min(-90_000_000)
    .max(90_000_000)
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  longitudeMicros: z
    .number()
    .int()
    .min(-180_000_000)
    .max(180_000_000)
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  playStyle: playStyleSchema
    .nullable()
    .optional()
    .transform((v) => v ?? null),
});

export type UpdateProfileDetailsInput = z.input<
  typeof updateProfileDetailsArgs
>;

const detailsOrPreference = z.union([
  z.strictObject({ moveConfirmation: z.enum(['slow', 'always', 'never']) }),
  updateProfileDetailsArgs.extend({ moveConfirmation: z.never().optional() }),
]);

export const updateProfileDetailsMutation = defineMutation<
  z.input<typeof detailsOrPreference>
>({
  name: 'updateProfileDetails',
  concerns: 'owner',
  args: detailsOrPreference,
  async run({ tx, env }, args) {
    const id = env.actorId;
    if (args.moveConfirmation !== undefined) {
      await tx.run(sql`
        INSERT INTO profile_details (id, owner_id, move_confirmation)
        VALUES (${id}, ${id}, ${args.moveConfirmation})
        ON CONFLICT (owner_id) DO UPDATE SET
          move_confirmation = EXCLUDED.move_confirmation
        WHERE profile_details.deleted_at IS NULL
      `);
      return;
    }
    await tx.run(sql`
      INSERT INTO profile_details (
        id, owner_id, city, region, country, timezone, latitude_micros,
        longitude_micros, play_style, deleted_at
      ) VALUES (
        ${id}, ${id}, ${args.city ?? null}, ${args.region ?? null}, ${args.country ?? null},
        ${args.timezone ?? null}, ${args.latitudeMicros ?? null}, ${args.longitudeMicros ?? null},
        ${args.playStyle ?? null}, NULL
      )
      ON CONFLICT (owner_id) DO UPDATE SET
        city = EXCLUDED.city,
        region = EXCLUDED.region,
        country = EXCLUDED.country,
        timezone = EXCLUDED.timezone,
        latitude_micros = EXCLUDED.latitude_micros,
        longitude_micros = EXCLUDED.longitude_micros,
        play_style = EXCLUDED.play_style,
        deleted_at = NULL
    `);
  },
});
