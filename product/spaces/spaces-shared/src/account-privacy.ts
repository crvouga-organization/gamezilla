import sql from '@platform/sql-shared/sql';
import { mapSqlPerTable } from '@platform/sql-shared/sql-batches';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';
import {
  decompressRoomState,
  eraseKeptRoomRowInSql,
  readKeptRoomRowsByTopicsFromSql,
} from './kept-rooms';
import { changeSpaceRoomMembership } from './space-withdrawal';

export const SPACES_PRIVACY: AccountPrivacyContribution = {
  name: 'spaces',
  tables: [
    'spaces',
    'spaces_users',
    'spaces_open_sessions',
    'spaces_kept_rooms',
  ],
  snapshot: async ({ tx, env }) => {
    const hosted = await tx.query(
      sql<
        Record<string, unknown>
      >`SELECT id, title, created_at, COALESCE(stopped_at, ended_at) AS stopped_at, visibility,
               CASE WHEN theme_host_id = ${env.actorId} THEN theme END AS theme
        FROM spaces WHERE host_id = ${env.actorId} OR host_account_id = ${env.actorId} OR host_member_id = ${env.actorId}`
    );
    const joined = await tx.query(
      sql<
        Record<string, unknown>
      >`SELECT space_id, created_at FROM spaces_users WHERE user_id = ${env.actorId}`
    );
    const topicSet = new Set<string>();
    for (const row of hosted) {
      if (typeof row['id'] === 'string') topicSet.add(`space:${row['id']}`);
    }
    for (const row of joined) {
      if (typeof row['space_id'] === 'string')
        topicSet.add(`space:${row['space_id']}`);
    }
    const keptRows = await readKeptRoomRowsByTopicsFromSql(tx, [...topicSet]);
    const keptRooms = await Promise.all(
      keptRows.map(async (row) => ({
        topic: row.topic,
        space_id: row.space_id,
        format_version: Number(row.format_version),
        uncompressed_bytes: Number(row.uncompressed_bytes),
        content_sha256: row.content_sha256,
        archived_at: row.archived_at,
        erased_at: row.erased_at,
        state: await decompressRoomState(row),
      }))
    );
    return { hosted, joined, keptRooms };
  },
  withdrawalStatus: 'immediate',
  withdraw: async ({ tx, env }) => {
    const places = await tx.query(
      sql<{
        id: string;
        host_id: string | null;
        host_account_id: string | null;
        host_member_id: string | null;
      }>`
        SELECT id, host_id, host_account_id, host_member_id FROM spaces WHERE host_id = ${env.actorId}
        UNION
        SELECT id, host_id, host_account_id, host_member_id FROM spaces WHERE host_account_id = ${env.actorId}
        UNION
        SELECT id, host_id, host_account_id, host_member_id FROM spaces WHERE host_member_id = ${env.actorId}
        UNION
        SELECT s.id, s.host_id, s.host_account_id, s.host_member_id FROM spaces_users u INNER JOIN spaces s ON s.id = u.space_id WHERE u.user_id = ${env.actorId}
      `
    );
    for (const place of places)
      await changeSpaceRoomMembership(
        { tx, env },
        place.id,
        [place.host_id, place.host_account_id, place.host_member_id].includes(
          env.actorId
        )
          ? 'stopped'
          : 'left',
        env.accountId ?? env.actorId
      );
    const now = (env.serverNow ?? env.now)().toISOString();
    await tx.run(
      sql`UPDATE spaces SET stopped_at = ${now}, ended_at = ${now} WHERE (host_id = ${env.actorId} OR host_account_id = ${env.actorId} OR host_member_id = ${env.actorId}) AND stopped_at IS NULL AND ended_at IS NULL`
    );
    await tx.run(
      sql`UPDATE spaces_users SET deleted_at = ${now}, participation_revision = participation_revision + 1 WHERE user_id = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE spaces_open_sessions SET deleted_at = ${now} WHERE device_id IN (SELECT device_id FROM auth_account_devices WHERE user_id = ${env.actorId})`
    );
  },
  erase: async ({ tx, env }, rooms) => {
    const places = await tx.query(
      sql<{
        id: string;
      }>`
        SELECT id FROM spaces WHERE host_id = ${env.actorId}
        UNION
        SELECT id FROM spaces WHERE host_account_id = ${env.actorId}
        UNION
        SELECT id FROM spaces WHERE host_member_id = ${env.actorId}
        UNION
        SELECT s.id FROM spaces_users u INNER JOIN spaces s ON s.id = u.space_id WHERE u.user_id = ${env.actorId}
      `
    );
    const replacements = new Map<string, string>();
    for (const place of places) {
      const topic = `space:${place.id}`;
      const replacement = `former-person:${env.createId()}`;
      replacements.set(topic, replacement);
      await rooms.eraseIdentity(topic, env.actorId, replacement);
    }
    const now = (env.serverNow ?? env.now)().toISOString();
    const keptRows = await readKeptRoomRowsByTopicsFromSql(tx, [
      ...replacements.keys(),
    ]);
    await mapSqlPerTable(keptRows, (row) => {
      const replacement =
        replacements.get(row.topic) ?? `former-person:${env.createId()}`;
      return eraseKeptRoomRowInSql(
        tx,
        row,
        { identity: env.actorId, replacement },
        now
      );
    });
    await tx.run(
      sql`UPDATE spaces SET theme = ${null}, theme_host_id = ${null} WHERE theme_host_id = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE spaces SET host_id = ${null}, host_account_id = ${null}, host_member_id = ${null}, title = ${'Stopped space'} WHERE host_id = ${env.actorId} OR host_account_id = ${env.actorId} OR host_member_id = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE spaces_users SET user_id = ${null}, created_by_account_id = ${null} WHERE user_id = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE spaces_users SET created_by_account_id = ${null} WHERE created_by_account_id = ${env.actorId}`
    );
  },
};
