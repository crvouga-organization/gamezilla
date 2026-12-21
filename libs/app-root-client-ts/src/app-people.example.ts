import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_EXPIRES_AT_KEY,
  SESSION_EXTERNAL_USER_ID_KEY,
  SESSION_REFRESHED_AT_KEY,
  SESSION_TOKEN_KEY,
} from '@libs/auth-shared-ts/auth-storage-keys';
import { canonicalUserPair } from '@libs/friends-shared-ts/canonical-pair';
import { pairId } from '@libs/friends-shared-ts/pair-id';
import { serializeDefaultAvatarConfig } from '@libs/profile-shared-ts/avatar-config';
import type { SecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

export type ExamplePerson = { readonly id: string; readonly username: string };

function person(suffix: string, username: string): ExamplePerson {
  return { id: `5a1e0000-0000-4000-8000-0000000000${suffix}`, username };
}

export const AVERY = person('01', 'avery');
export const JORDAN = person('02', 'jordan_plays');
export const MORGAN = person('03', 'morgan');
export const ROBIN = person('04', 'robin_42');
export const SAM = person('05', 'sam');
export const CASEY = person('09', 'casey');
export const EVERYONE = [AVERY, JORDAN, MORGAN, ROBIN, SAM, CASEY] as const;

const DEVICE = 'de71ce00-0000-4000-8000-000000000001';
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** This device already holds Avery's session, refreshed a moment ago. */
export async function signInAsAvery(
  storage: SecureStorageStore,
  now: number
): Promise<void> {
  await storage.write(DEVICE_ID_KEY, DEVICE);
  await storage.write(LAST_LOCAL_ACCOUNT_ID_KEY, AVERY.id);
  await storage.write(SESSION_TOKEN_KEY, 'example-session');
  await storage.write(SESSION_EXTERNAL_USER_ID_KEY, 'example-avery');
  await storage.write(
    SESSION_EXPIRES_AT_KEY,
    new Date(now + 30 * DAY_MS).toISOString()
  );
  await storage.write(SESSION_REFRESHED_AT_KEY, String(now));
}

export type Seed = (db: SqlClient, now: number) => Promise<void>;

export const seedPeople: Seed = async (db, now) => {
  const at = new Date(now - 90 * DAY_MS).toISOString();
  for (const { id, username } of EVERYONE) {
    await db.run(sql`
      INSERT INTO auth_users (id, is_anon, created_at, updated_at)
      VALUES (${id}, ${false}, ${at}, ${at})
      ON CONFLICT (id) DO NOTHING
    `);
    await db.run(sql`
      INSERT INTO profile (
        id, username, username_norm, username_changed_at, avatar_config,
        account_kind, created_at, updated_at
      ) VALUES (
        ${id}, ${username}, ${username}, ${at},
        ${serializeDefaultAvatarConfig(id)}, ${null}, ${at}, ${at}
      )
      ON CONFLICT (id) DO NOTHING
    `);
  }
};

export function seedFriends(...friends: readonly ExamplePerson[]): Seed {
  return async (db, now) => {
    const at = new Date(now - 30 * DAY_MS).toISOString();
    for (const friend of friends) {
      const { userLow, userHigh } = canonicalUserPair(AVERY.id, friend.id);
      await db.run(sql`
        INSERT INTO friends_friendships (
          id, user_low, user_high, created_at, updated_at
        ) VALUES (${pairId(userLow, userHigh)}, ${userLow}, ${userHigh}, ${at}, ${at})
      `);
    }
  };
}

export function seedRequest(from: ExamplePerson, to: ExamplePerson): Seed {
  return async (db, now) => {
    const at = new Date(now - 2 * HOUR_MS).toISOString();
    await db.run(sql`
      INSERT INTO friends_requests (
        id, from_user_id, to_user_id, status, created_at, updated_at
      ) VALUES (
        ${pairId(from.id, to.id)}, ${from.id}, ${to.id}, ${'pending'}, ${at}, ${at}
      )
    `);
  };
}

export type ExampleSpace = {
  readonly id: string;
  readonly host: ExamplePerson;
  readonly title: string | null;
  readonly guests: readonly ExamplePerson[];
  readonly stopped?: boolean | undefined;
};

export const GAME_NIGHT: ExampleSpace = {
  id: '5bace000-0000-4000-8000-000000000001',
  host: JORDAN,
  title: 'Friday game night',
  guests: [MORGAN],
};

export const ROBINS_SPACE: ExampleSpace = {
  id: '5bace000-0000-4000-8000-000000000002',
  host: ROBIN,
  title: null,
  guests: [],
};

export const MY_SPACE: ExampleSpace = {
  id: '5bace000-0000-4000-8000-000000000003',
  host: AVERY,
  title: 'Chess with friends',
  guests: [],
};

export function seedSpace(space: ExampleSpace): Seed {
  return async (db, now) => {
    const at = new Date(now - 2 * HOUR_MS).toISOString();
    const stoppedAt =
      space.stopped === true ? new Date(now - HOUR_MS).toISOString() : null;
    const hostDevice =
      space.host === AVERY ? DEVICE : `device-${space.host.username}`;
    await db.run(sql`
      INSERT INTO spaces (
        id, title, host_id, host_member_id, host_account_id, visibility,
        created_at, updated_at, ended_at, stopped_at, hosting_limit_reached
      ) VALUES (
        ${space.id}, ${space.title}, ${hostDevice}, ${space.host.id},
        ${space.host.id}, ${'public'}, ${at}, ${at}, ${stoppedAt}, ${stoppedAt},
        ${false}
      )
    `);
    for (const member of [space.host, ...space.guests])
      await db.run(sql`
        INSERT INTO spaces_users (
          id, space_id, user_id, joined, participation_revision,
          created_at, updated_at
        ) VALUES (
          ${`${space.id}:${member.id}`}, ${space.id}, ${member.id}, ${true}, ${0},
          ${at}, ${at}
        )
      `);
  };
}

/** This device still has the space open, as it does behind another screen. */
export function seedOpenSession(space: ExampleSpace): Seed {
  return async (db, now) => {
    const at = new Date(now - HOUR_MS).toISOString();
    await db.run(sql`
      INSERT INTO spaces_open_sessions (
        id, space_id, device_id, opened_at, join_announced,
        participation_revision, created_at, updated_at
      ) VALUES (
        ${`${DEVICE}:${space.id}`}, ${space.id}, ${DEVICE}, ${at}, ${true},
        ${0}, ${at}, ${at}
      )
    `);
  };
}
