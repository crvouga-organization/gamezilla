import {
  reportQueue,
  reportRow,
} from '@libs/friends-shared-ts/report-queue-query';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { queryRequires } from '@libs/permissions-shared-ts/query-permission';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { implementQuery } from '@pkgs/sync-engine-server-ts/implement-query';

export const reportQueueRunner = implementQuery(reportQueue, {
  authorize: queryRequires(PERMISSION.adminAccess),
  async run({ db }) {
    const rows =
      await db.query(sql`SELECT id,review_key,reason,target_kind,subject_id,target_id,evidence,detail
      FROM friends_reports WHERE decision IS NULL AND review_key IS NOT NULL ORDER BY created_at,id LIMIT 8`);
    return { reports: rows.map((row) => reportRow.parse(row)) };
  },
});
