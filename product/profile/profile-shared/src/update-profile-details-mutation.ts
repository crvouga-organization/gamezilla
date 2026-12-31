import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { userTextArg } from '@product/moderation-shared/moderated-args';
import * as z from 'zod';
import { setupPreference, withSetupPreset } from './setup-preference';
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

export type UpdateProfileDetailsInput = z.output<
  typeof updateProfileDetailsArgs
>;

export const updateProfileDetailsMutation = defineMutation({
  name: 'updateProfileDetails',
  concerns: 'owner',
  args: z.union([
    z.strictObject({ setupPreset: setupPreference }),
    updateProfileDetailsArgs.extend({ setupPreset: z.never().optional() }),
  ]),
  async run({ tx, env }, args) {
    const id = env.actorId;
    if (args.setupPreset !== undefined) {
      const [row] = await tx.query(sql<{ setup_presets: string | null }>`
        SELECT setup_presets FROM profile_details WHERE owner_id = ${id} AND deleted_at IS NULL
      `);
      const value = withSetupPreset(row?.setup_presets, args.setupPreset);
      await tx.run(sql`
        INSERT INTO profile_details (id, owner_id, setup_presets)
        VALUES (${id}, ${id}, ${value})
        ON CONFLICT (owner_id) DO UPDATE SET setup_presets = EXCLUDED.setup_presets
        WHERE profile_details.deleted_at IS NULL
      `);
      return;
    }
    await tx.run(sql`
      INSERT INTO profile_details (
        id, owner_id, city, region, country, timezone, latitude_micros,
        longitude_micros, play_style, deleted_at
      ) VALUES (
        ${id}, ${id}, ${args.city}, ${args.region}, ${args.country},
        ${args.timezone}, ${args.latitudeMicros}, ${args.longitudeMicros},
        ${args.playStyle}, NULL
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
