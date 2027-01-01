import { defineTable } from '@platform/db-schema-shared/define-table';

export const bugReports = defineTable({
  domain: 'bug',
  name: 'bug_reports',
  columns: {
    report_id: 'text',
    reporter_id: 'text',
    report_day: 'text',
    status: 'text',
    schema_version: 'text',
    description: 'text',
    reported_at: 'timestamp',
    report_json: 'json',
    issue_id: 'text',
    issue_url: 'text',
    issue_location: 'text',
    reservation_owner: 'text',
    reservation_expires_at: 'timestamp',
    content_sha256: 'text',
  },
  uniqueIndexes: ['report_id'],
  indexes: [['report_day', 'reporter_id'], 'reporter_id'],
});

export const bugReportDailyLimits = defineTable({
  domain: 'bug',
  name: 'bug_report_daily_limits',
  columns: {
    day: 'text',
    scope: 'text',
    reporter_id: 'text',
    report_count: 'integer',
    baseline_synced_at: 'timestamp',
  },
  uniqueIndexes: [['day', 'scope', 'reporter_id']],
});

export const FEEDBACK_TABLES = [bugReports, bugReportDailyLimits] as const;
