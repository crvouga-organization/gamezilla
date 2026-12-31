import sql from '@platform/sql-shared/sql';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';
import { changeSpaceRoomMembership } from './space-withdrawal';

export const SPACES_PRIVACY: AccountPrivacyContribution = {
  name: 'spaces',
  tables: ['spaces', 'spaces_users', 'spaces_open_sessions'],
  snapshot: async ({ tx, env }) => ({
    hosted: await tx.query(
      sql<
        Record<string, unknown>
      >`SELECT id, title, created_at, COALESCE(stopped_at, ended_at) AS stopped_at, visibility,
               CASE WHEN theme_host_id = ${env.actorId} THEN theme END AS theme
        FROM spaces WHERE host_id = ${env.actorId} OR host_account_id = ${env.actorId} OR host_member_id = ${env.actorId}`
    ),
    joined: await tx.query(
      sql<
        Record<string, unknown>
      >`SELECT space_id, created_at FROM spaces_users WHERE user_id = ${env.actorId}`
    ),
  }),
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
    for (const place of places)
      await rooms.eraseIdentity(
        `space:${place.id}`,
        env.actorId,
        `former-person:${env.createId()}`
      );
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
