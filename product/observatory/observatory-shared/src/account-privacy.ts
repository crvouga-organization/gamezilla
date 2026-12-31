import sql from '@platform/sql-shared/sql';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';

export const OBSERVATORY_PRIVACY: AccountPrivacyContribution = {
  name: 'live sessions',
  tables: ['population_live_sessions'],
  snapshot: async ({ tx, env }) => ({
    sessions: await tx.query(
      sql<
        Record<string, unknown>
      >`SELECT place, activity, game, heartbeat_at, updated_at FROM population_live_sessions WHERE account_id = ${env.actorId} AND deleted_at IS NULL`
    ),
  }),
  withdrawalStatus: 'immediate',
  withdraw: async ({ tx, env }) => {
    const now = (env.serverNow ?? env.now)().toISOString();
    await tx.run(
      sql`UPDATE population_live_sessions SET deleted_at = ${now}, updated_at = ${now} WHERE account_id = ${env.actorId} AND deleted_at IS NULL`
    );
  },
  erase: async ({ tx, env }) => {
    const now = (env.serverNow ?? env.now)().toISOString();
    await tx.run(
      sql`UPDATE population_live_sessions SET account_id = ${null}, device_id = ${null}, place = ${null}, activity = ${null}, game = ${null}, frame = ${null}, deleted_at = COALESCE(deleted_at, ${now}), updated_at = ${now} WHERE account_id = ${env.actorId}`
    );
  },
};
