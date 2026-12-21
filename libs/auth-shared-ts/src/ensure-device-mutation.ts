import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { finishWriteWave } from '@pkgs/sync-engine-shared-ts/predicted-write';
import * as z from 'zod';

const deviceSnapshot = z.object({
  platform: z.string().nullable(),
  os_name: z.string().nullable(),
  os_version: z.string().nullable(),
  device_model_name: z.string().nullable(),
  device_brand: z.string().nullable(),
  device_name: z.string().nullable(),
  app_version: z.string().nullable(),
  app_build_number: z.string().nullable(),
  user_agent: z.string().nullable(),
});

const DEVICE_LAST_SEEN_REFRESH_MS = 5 * 60_000;

export const ensureDeviceMutation = defineMutation({
  name: 'ensureDevice',
  startedByApp: true,
  sealsAtWrite: true,
  args: deviceSnapshot,
  async run({ tx, env }, snapshot) {
    const nowDate = env.now();
    const now = nowDate.toISOString();
    const staleBefore = new Date(
      nowDate.getTime() - DEVICE_LAST_SEEN_REFRESH_MS
    ).toISOString();
    await finishWriteWave(
      tx,
      tx.run(sql`
      INSERT INTO auth_devices (
        id, created_at, first_seen_at, last_seen_at,
        platform, os_name, os_version, device_model_name, device_brand,
        device_name, app_version, app_build_number, user_agent
      )
      VALUES (
        ${env.deviceId}, ${now}, ${now}, ${now},
        ${snapshot.platform}, ${snapshot.os_name}, ${snapshot.os_version},
        ${snapshot.device_model_name}, ${snapshot.device_brand},
        ${snapshot.device_name}, ${snapshot.app_version},
        ${snapshot.app_build_number}, ${snapshot.user_agent}
      )
      ON CONFLICT (id) DO UPDATE SET
        last_seen_at = excluded.last_seen_at,
        platform = COALESCE(excluded.platform, auth_devices.platform),
        os_name = COALESCE(excluded.os_name, auth_devices.os_name),
        os_version = COALESCE(excluded.os_version, auth_devices.os_version),
        device_model_name = COALESCE(
          excluded.device_model_name,
          auth_devices.device_model_name
        ),
        device_brand = COALESCE(excluded.device_brand, auth_devices.device_brand),
        device_name = COALESCE(excluded.device_name, auth_devices.device_name),
        app_version = COALESCE(excluded.app_version, auth_devices.app_version),
        app_build_number = COALESCE(
          excluded.app_build_number,
          auth_devices.app_build_number
        ),
        user_agent = COALESCE(excluded.user_agent, auth_devices.user_agent)
      WHERE
        auth_devices.last_seen_at IS NULL
        OR auth_devices.last_seen_at <= ${staleBefore}
        OR (excluded.platform IS NOT NULL AND (auth_devices.platform IS NULL OR auth_devices.platform <> excluded.platform))
        OR (excluded.os_name IS NOT NULL AND (auth_devices.os_name IS NULL OR auth_devices.os_name <> excluded.os_name))
        OR (excluded.os_version IS NOT NULL AND (auth_devices.os_version IS NULL OR auth_devices.os_version <> excluded.os_version))
        OR (excluded.device_model_name IS NOT NULL AND (auth_devices.device_model_name IS NULL OR auth_devices.device_model_name <> excluded.device_model_name))
        OR (excluded.device_brand IS NOT NULL AND (auth_devices.device_brand IS NULL OR auth_devices.device_brand <> excluded.device_brand))
        OR (excluded.device_name IS NOT NULL AND (auth_devices.device_name IS NULL OR auth_devices.device_name <> excluded.device_name))
        OR (excluded.app_version IS NOT NULL AND (auth_devices.app_version IS NULL OR auth_devices.app_version <> excluded.app_version))
        OR (excluded.app_build_number IS NOT NULL AND (auth_devices.app_build_number IS NULL OR auth_devices.app_build_number <> excluded.app_build_number))
        OR (excluded.user_agent IS NOT NULL AND (auth_devices.user_agent IS NULL OR auth_devices.user_agent <> excluded.user_agent))
    `)
    );
  },
});

export const AUTH_MUTATIONS = [ensureDeviceMutation] as const;
