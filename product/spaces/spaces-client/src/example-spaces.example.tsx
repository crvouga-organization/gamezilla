import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { EXAMPLE_DEVICE_ID } from '@product/app-root-client/app-session.example';
import {
  AVERY,
  type ExamplePerson,
  JORDAN,
  MORGAN,
  ROBIN,
} from './example-people.example';

const HOUR_MS = 60 * 60 * 1000;

export type ExampleSpace = {
  readonly id: string;
  readonly host: ExamplePerson;
  readonly title: string | null;
  readonly guests: readonly ExamplePerson[];
  readonly stopped?: boolean | undefined;
  readonly controlledFrom?: string | undefined;
  readonly playing?: string | undefined;
  readonly screen?: string | undefined;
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

export function seedSpace(space: ExampleSpace) {
  return async (db: SqlClient, now: number): Promise<void> => {
    const at = new Date(now - 2 * HOUR_MS).toISOString();
    const stoppedAt =
      space.stopped === true ? new Date(now - HOUR_MS).toISOString() : null;
    const hostDevice =
      space.host.id === AVERY.id
        ? EXAMPLE_DEVICE_ID
        : `device-${space.host.username}`;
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

export function seedOpenSession(space: ExampleSpace) {
  return async (db: SqlClient, now: number): Promise<void> => {
    const at = new Date(now - HOUR_MS).toISOString();
    await db.run(sql`
      INSERT INTO spaces_open_sessions (
        id, space_id, device_id, opened_at, join_announced,
        participation_revision, created_at, updated_at
      ) VALUES (
        ${`${EXAMPLE_DEVICE_ID}:${space.id}`}, ${space.id}, ${EXAMPLE_DEVICE_ID},
        ${at}, ${true}, ${0}, ${at}, ${at}
      )
    `);
  };
}
