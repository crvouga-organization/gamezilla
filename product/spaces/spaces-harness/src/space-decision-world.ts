import { BILLING_TABLES } from '@product/billing-shared/tables';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import {
  countInput,
  DMN_INPUT,
  spacePresenceOf,
} from '@product/permissions-shared/people';
import type { ServerCase } from '@product/permissions-shared/server';
import {
  spaceOpenSessionEntityId,
  spaceUserEntityId,
} from '@product/spaces-shared/participation-ids';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import sql from '@platform/sql-shared/sql';

export const SPACE_TABLES = [
  ...BILLING_TABLES,
  ...FRIENDS_TABLES,
  ...SPACES_TABLES,
  ...OUTBOX_TABLES,
];

export const SPACE_ID = 'the-space';

const OTHER_HOST = 'someone-else';

const SEEDED_AT = '2026-09-19T08:00:00.000Z';

export function memberIdOf(c: ServerCase): string {
  return c.env.accountId ?? c.env.actorId;
}

async function insertSpace(
  c: ServerCase,
  space: { readonly id: string; readonly hostId: string }
): Promise<void> {
  const own = space.hostId === memberIdOf(c);
  const hostDevice = own ? c.env.deviceId : 'someone-device';
  const hostAccount = own ? c.env.accountId : space.hostId;
  await c.db.run(sql`
    INSERT INTO spaces (
      id, title, host_id, host_member_id, host_account_id, visibility,
      stopped_at, ended_at, created_at, updated_at, deleted_at
    ) VALUES (
      ${space.id}, ${null}, ${hostDevice}, ${space.hostId}, ${hostAccount},
      ${'public'}, ${null}, ${null}, ${SEEDED_AT}, ${SEEDED_AT}, ${null}
    )
  `);
  await insertSpaceUser(c, { spaceId: space.id, userId: space.hostId });
}

async function insertSpaceUser(
  c: ServerCase,
  row: { readonly spaceId: string; readonly userId: string }
): Promise<void> {
  await c.db.run(sql`
    INSERT INTO spaces_users (
      id, space_id, user_id, created_by_account_id, joined, participation_revision,
      created_at, updated_at, deleted_at
    ) VALUES (
      ${spaceUserEntityId(row.spaceId, row.userId)}, ${row.spaceId},
      ${row.userId}, ${null}, ${true}, ${0}, ${SEEDED_AT}, ${SEEDED_AT}, ${null}
    )
  `);
}

export async function seedOpenSpaces(c: ServerCase): Promise<void> {
  const open = countInput(c.input, DMN_INPUT.open);
  for (let index = 0; index < open; index += 1) {
    await insertSpace(c, {
      id: `open-space-${String(index)}`,
      hostId: memberIdOf(c),
    });
  }
}

export async function seedPlaceInSpace(c: ServerCase): Promise<void> {
  const presence = spacePresenceOf(c.input);
  const hostId = presence === 'host' ? memberIdOf(c) : OTHER_HOST;
  await insertSpace(c, { id: SPACE_ID, hostId });
  if (presence === 'guest') {
    await insertSpaceUser(c, { spaceId: SPACE_ID, userId: memberIdOf(c) });
  }
}

export async function seedPlaceInSpaceOnDevice(c: ServerCase): Promise<void> {
  await seedPlaceInSpace(c);
  await c.db.run(sql`
    INSERT INTO spaces_open_sessions (
      id, space_id, device_id, opened_at, join_announced, participation_revision,
      created_at, updated_at, deleted_at
    ) VALUES (
      ${spaceOpenSessionEntityId(c.env.deviceId, SPACE_ID)}, ${SPACE_ID},
      ${c.env.deviceId}, ${SEEDED_AT}, ${true}, ${0}, ${SEEDED_AT}, ${SEEDED_AT},
      ${null}
    )
  `);
}
