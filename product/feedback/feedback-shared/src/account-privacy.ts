import sql from '@platform/sql-shared/sql';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';

export const FEEDBACK_PRIVACY: AccountPrivacyContribution = {
  name: 'bug reports',
  tables: ['bug_reports', 'bug_report_daily_limits'],
  snapshot: async ({ tx, env }) => ({
    reports: await tx.query(
      sql<
        Record<string, unknown>
      >`SELECT report_id, report_day, status, schema_version, description, reported_at, report_json, issue_id, issue_url, issue_location
        FROM bug_reports
        WHERE reporter_id IN (SELECT device_id FROM auth_account_devices WHERE user_id = ${env.actorId})`
    ),
  }),
  withdrawalStatus: 'immediate',
  withdraw: () => Promise.resolve(),
  erase: async ({ tx, env }) => {
    const now = (env.serverNow ?? env.now)().toISOString();
    await tx.run(
      sql`UPDATE bug_reports
        SET reporter_id = ${null},
            description = ${'[erased]'},
            report_json = ${null},
            content_sha256 = ${null},
            reservation_owner = ${null},
            reservation_expires_at = ${null},
            updated_at = ${now}
        WHERE reporter_id IN (SELECT device_id FROM auth_account_devices WHERE user_id = ${env.actorId})`
    );
    await tx.run(
      sql`UPDATE bug_report_daily_limits
        SET reporter_id = ${null},
            deleted_at = ${now},
            updated_at = ${now}
        WHERE scope = ${'reporter'}
          AND reporter_id IN (SELECT device_id FROM auth_account_devices WHERE user_id = ${env.actorId})`
    );
  },
};
