import {
  reportQueue,
  reportRow,
} from '@product/friends-shared/report-queue-query';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';
import sql from '@platform/sql-shared/sql';
import { implementQuery } from '@platform/sync-engine-server/implement-query';

export const reportQueueRunner = implementQuery(reportQueue, {
  authorize: queryRequires(PERMISSION.adminAccess),
  async run({ db }) {
    const rows =
      await db.query(sql`SELECT id,review_key,reason,target_kind,subject_id,target_id,evidence,detail
      FROM friends_reports WHERE decision IS NULL AND review_key IS NOT NULL ORDER BY created_at,id LIMIT 8`);
    return { reports: rows.map((row) => reportRow.parse(row)) };
  },
});
