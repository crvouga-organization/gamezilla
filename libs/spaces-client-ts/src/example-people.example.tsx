import { EXAMPLE_ACCOUNT_ID } from '@libs/app-root-client-ts/app-session.example';
import { seedAccount } from '@libs/auth-client-ts/example-accounts.example';
import { serializeDefaultAvatarConfig } from '@libs/profile-shared-ts/avatar-config';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

export type ExamplePerson = { readonly id: string; readonly username: string };

function person(suffix: string, username: string): ExamplePerson {
  return { id: `5a1e0000-0000-4000-8000-0000000000${suffix}`, username };
}

export const AVERY: ExamplePerson = {
  id: EXAMPLE_ACCOUNT_ID,
  username: 'avery',
};
export const JORDAN = person('02', 'jordan_plays');
export const MORGAN = person('03', 'morgan');
export const ROBIN = person('04', 'robin_42');
export const SAM = person('05', 'sam');
export const CASEY = person('09', 'casey');

const JOINED_AGO_MS = 90 * 24 * 60 * 60 * 1000;

export async function seedPeople(db: SqlClient, now: number): Promise<void> {
  const at = new Date(now - JOINED_AGO_MS).toISOString();
  for (const { id, username } of [AVERY, JORDAN, MORGAN, ROBIN, SAM, CASEY]) {
    await seedAccount(db, id, at);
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
}
