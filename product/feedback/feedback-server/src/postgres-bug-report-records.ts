import { assert } from '@platform/assert-shared/singleton';
import type { Clock } from '@platform/clock-shared/types';
import { writeUtf8 } from '@platform/object-store-shared/helpers';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { mapSqlPerTable } from '@platform/sql-shared/sql-batches';
import {
  canonicalJson,
  sha256Hex,
} from '@platform/sync-engine-shared/canonical';
import { BUG_REPORT_ID } from '@product/feedback-shared/bug-report';
import type {
  BugReport,
  BugReportRecords,
  BugReportReservation,
  CreatedIssue,
  DailyBugReports,
  ReceivedBugReport,
} from '@product/feedback-shared/types';
import type { DayBugReportEntry } from './github-bug-report-records';

const JSON_TYPE = 'application/json';
const DAY_FORMAT = /^\d{4}-\d{2}-\d{2}$/;
const RESERVATION_MS = 5 * 60_000;
const SHA256_HEX_LENGTH = 64;

type BugReportRow = {
  readonly status: string;
  readonly reporter_id: string | null;
  readonly issue_id: string | null;
  readonly issue_url: string | null;
  readonly issue_location: string | null;
};

type DailyLimitRow = {
  readonly scope: string;
  readonly report_count: number | string;
  readonly baseline_synced_at: string | null;
};

type RecordedDayRow = {
  readonly report_id: string;
  readonly reporter_id: string | null;
};

export type PostgresBugReportInner = BugReportRecords & {
  listOnDay?(day: string): Promise<readonly DayBugReportEntry[]>;
};

export type PostgresBugReportRecordsOptions = {
  readonly db: SqlClient;
  readonly inner: PostgresBugReportInner;
  readonly fallback?: Pick<BugReportRecords, 'find' | 'countOnDay'>;
  readonly mirrorStore?: ObjectStore;
  readonly clock: Pick<Clock, 'now'>;
  readonly createId: () => string;
  readonly onMirrorError?: (error: unknown) => void;
};

function issueFromRow(row: BugReportRow): CreatedIssue | null {
  if (row.issue_id === null) return null;
  return {
    id: row.issue_id,
    ...(row.issue_url !== null ? { url: row.issue_url } : {}),
    ...(row.issue_location !== null ? { location: row.issue_location } : {}),
  };
}

function receivedFromRow(row: BugReportRow): ReceivedBugReport | null {
  if (row.status !== 'recorded' || row.reporter_id === null) return null;
  const issue = issueFromRow(row);
  if (issue === null) return null;
  return { reporterId: row.reporter_id, issue };
}

async function readBugReportRow(
  tx: Pick<SqlTx, 'query'>,
  reportId: string
): Promise<BugReportRow | null> {
  const rows = await tx.query(
    sql<BugReportRow>`SELECT status, reporter_id, issue_id, issue_url, issue_location
      FROM bug_reports
      WHERE report_id = ${reportId} AND deleted_at IS NULL`
  );
  return rows[0] ?? null;
}

async function releaseReservation(
  db: SqlClient,
  reportId: string,
  owner: string
): Promise<void> {
  await db.run(
    sql`DELETE FROM bug_reports
      WHERE bug_reports.report_id = ${reportId}
        AND bug_reports.status = ${'reserved'}
        AND bug_reports.reservation_owner = ${owner}`
  );
}

async function reserveInPostgres(
  options: PostgresBugReportRecordsOptions,
  reportId: string
): Promise<BugReportReservation | null> {
  const nowMs = options.clock.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresIso = new Date(nowMs + RESERVATION_MS).toISOString();
  const owner = options.createId();
  return options.db.transaction(async (tx) => {
    const result = await tx.run(
      sql`INSERT INTO bug_reports (
          id, created_at, updated_at, deleted_at,
          report_id, status, reservation_owner, reservation_expires_at
        ) VALUES (
          ${reportId}, ${nowIso}, ${nowIso}, NULL,
          ${reportId}, ${'reserved'}, ${owner}, ${expiresIso}
        )
        ON CONFLICT (report_id) DO UPDATE SET
          reservation_owner = ${owner},
          reservation_expires_at = ${expiresIso},
          updated_at = ${nowIso}
        WHERE bug_reports.status = ${'reserved'}
          AND (bug_reports.reservation_expires_at IS NULL OR bug_reports.reservation_expires_at <= ${nowIso})`
    );
    if (result.changes === 0) {
      const existing = await readBugReportRow(tx, reportId);
      if (existing?.status === 'recorded') {
        return { release: () => Promise.resolve() };
      }
      return null;
    }
    return {
      release: () => releaseReservation(options.db, reportId, owner),
    };
  });
}

async function findInPostgres(
  options: PostgresBugReportRecordsOptions,
  reportId: string
): Promise<ReceivedBugReport | null> {
  if (!BUG_REPORT_ID.test(reportId)) return null;
  const row = await readBugReportRow(options.db, reportId);
  const found = row === null ? null : receivedFromRow(row);
  if (found !== null) return found;
  const fallback = options.fallback ?? options.inner;
  return fallback.find(reportId);
}

async function upsertDailyCount(
  tx: SqlTx,
  args: {
    readonly day: string;
    readonly scope: 'all' | 'reporter';
    readonly reporterId: string;
    readonly count: number;
    readonly syncedAt: string;
    readonly createId: () => string;
  }
): Promise<void> {
  const id = args.createId();
  await tx.run(
    sql`INSERT INTO bug_report_daily_limits (
        id, created_at, updated_at, deleted_at,
        day, scope, reporter_id, report_count, baseline_synced_at
      ) VALUES (
        ${id}, ${args.syncedAt}, ${args.syncedAt}, NULL,
        ${args.day}, ${args.scope}, ${args.reporterId}, ${args.count}, ${args.syncedAt}
      )
      ON CONFLICT (day, scope, reporter_id) DO UPDATE SET
        report_count = ${args.count},
        baseline_synced_at = ${args.syncedAt},
        updated_at = ${args.syncedAt},
        deleted_at = NULL`
  );
}

async function incrementDailyLimit(
  tx: SqlTx,
  args: {
    readonly day: string;
    readonly scope: 'all' | 'reporter';
    readonly reporterId: string;
    readonly nowIso: string;
    readonly createId: () => string;
  }
): Promise<void> {
  const id = args.createId();
  await tx.run(
    sql`INSERT INTO bug_report_daily_limits (
        id, created_at, updated_at, deleted_at,
        day, scope, reporter_id, report_count, baseline_synced_at
      ) VALUES (
        ${id}, ${args.nowIso}, ${args.nowIso}, NULL,
        ${args.day}, ${args.scope}, ${args.reporterId}, 1, NULL
      )
      ON CONFLICT (day, scope, reporter_id) DO UPDATE SET
        report_count = bug_report_daily_limits.report_count + 1,
        updated_at = ${args.nowIso},
        deleted_at = NULL`
  );
}

function collectDaySets(
  entries: readonly DayBugReportEntry[],
  pgRows: readonly RecordedDayRow[]
): {
  readonly allIds: Set<string>;
  readonly byReporter: Map<string, Set<string>>;
} {
  const allIds = new Set<string>();
  const byReporter = new Map<string, Set<string>>();
  const add = (id: string, reporterId: string | null): void => {
    allIds.add(id);
    if (reporterId === null) return;
    let owned = byReporter.get(reporterId);
    if (owned === undefined) {
      owned = new Set();
      byReporter.set(reporterId, owned);
    }
    owned.add(id);
  };
  for (const entry of entries) add(entry.id, entry.reporterId);
  for (const row of pgRows) add(row.report_id, row.reporter_id);
  return { allIds, byReporter };
}

async function syncDayBaseline(
  options: PostgresBugReportRecordsOptions,
  day: string,
  reporterId: string
): Promise<DailyBugReports | null> {
  if (options.inner.listOnDay === undefined) return null;
  const entries = await options.inner.listOnDay(day);
  const syncedAt = new Date(options.clock.now()).toISOString();
  return options.db.transaction(async (tx) => {
    const pgRows = await tx.query(
      sql<RecordedDayRow>`SELECT report_id, reporter_id
        FROM bug_reports
        WHERE report_day = ${day} AND status = ${'recorded'} AND deleted_at IS NULL`
    );
    const { allIds, byReporter } = collectDaySets(entries, pgRows);
    await upsertDailyCount(tx, {
      day,
      scope: 'all',
      reporterId: '',
      count: allIds.size,
      syncedAt,
      createId: options.createId,
    });
    await mapSqlPerTable([...byReporter.entries()], ([repId, ids]) =>
      upsertDailyCount(tx, {
        day,
        scope: 'reporter',
        reporterId: repId,
        count: ids.size,
        syncedAt,
        createId: options.createId,
      })
    );
    return {
      fromDevice: byReporter.get(reporterId)?.size ?? 0,
      total: allIds.size,
    };
  });
}

async function countOnDayInPostgres(
  options: PostgresBugReportRecordsOptions,
  day: string,
  reporterId: string
): Promise<DailyBugReports> {
  if (!DAY_FORMAT.test(day)) {
    return (options.fallback ?? options.inner).countOnDay(day, reporterId);
  }
  const rows = await options.db.query(
    sql<DailyLimitRow>`SELECT scope, report_count, baseline_synced_at
      FROM bug_report_daily_limits
      WHERE day = ${day}
        AND deleted_at IS NULL
        AND ((scope = ${'all'} AND reporter_id = ${''}) OR (scope = ${'reporter'} AND reporter_id = ${reporterId}))`
  );
  const allRow = rows.find((row) => row.scope === 'all');
  if (allRow?.baseline_synced_at != null) {
    const reporterRow = rows.find((row) => row.scope === 'reporter');
    return {
      fromDevice: Number(reporterRow?.report_count ?? 0),
      total: Number(allRow.report_count),
    };
  }
  const synced = await syncDayBaseline(options, day, reporterId);
  if (synced !== null) return synced;
  return (options.fallback ?? options.inner).countOnDay(day, reporterId);
}

async function mirrorRecordedToObjectStore(
  options: PostgresBugReportRecordsOptions,
  report: BugReport,
  issue: CreatedIssue,
  day: string
): Promise<void> {
  const store = options.mirrorStore;
  if (store === undefined) return;
  const receipt: ReceivedBugReport = { reporterId: report.reporterId, issue };
  try {
    await Promise.all([
      writeUtf8(
        store,
        `reports/${report.id}/receipt.json`,
        JSON.stringify(receipt),
        JSON_TYPE
      ),
      writeUtf8(
        store,
        `limits/${day}/reporters/${report.reporterId}/${report.id}`,
        '',
        'text/plain'
      ),
      writeUtf8(store, `limits/${day}/all/${report.id}`, '', 'text/plain'),
    ]);
  } catch (error) {
    options.onMirrorError?.(error);
  }
}

async function saveReport(
  tx: SqlTx,
  report: BugReport,
  created: CreatedIssue,
  nowIso: string
) {
  const reportDay = nowIso.slice(0, 10);
  const contentSha256 = sha256Hex(canonicalJson(report));
  assert.equals(
    contentSha256.length,
    SHA256_HEX_LENGTH,
    'bug report content_sha256 must be a 64-character hex digest'
  );
  const reportJson = JSON.stringify(report);
  return tx.run(
    sql`INSERT INTO bug_reports (
          id, created_at, updated_at, deleted_at,
          report_id, reporter_id, report_day, status,
          schema_version, description, reported_at, report_json,
          issue_id, issue_url, issue_location,
          reservation_owner, reservation_expires_at, content_sha256
        ) VALUES (
          ${report.id}, ${nowIso}, ${nowIso}, NULL,
          ${report.id}, ${report.reporterId}, ${reportDay}, ${'recorded'},
          ${report.schema}, ${report.description}, ${report.createdAt}, ${reportJson},
          ${created.id}, ${created.url ?? null}, ${created.location ?? null},
          NULL, NULL, ${contentSha256}
        )
        ON CONFLICT (report_id) DO UPDATE SET
          reporter_id = ${report.reporterId},
          report_day = ${reportDay},
          status = ${'recorded'},
          schema_version = ${report.schema},
          description = ${report.description},
          reported_at = ${report.createdAt},
          report_json = ${reportJson},
          issue_id = ${created.id},
          issue_url = ${created.url ?? null},
          issue_location = ${created.location ?? null},
          reservation_owner = NULL,
          reservation_expires_at = NULL,
          content_sha256 = ${contentSha256},
          updated_at = ${nowIso},
          deleted_at = NULL
        WHERE bug_reports.status <> ${'recorded'}`
  );
}

async function recordInPostgres(
  options: PostgresBugReportRecordsOptions,
  report: BugReport
): Promise<CreatedIssue> {
  const existing = await readBugReportRow(options.db, report.id);
  const recorded = existing === null ? null : receivedFromRow(existing);
  if (recorded !== null) {
    if (recorded.reporterId !== report.reporterId) {
      throw new Error('Bug report id already used');
    }
    return recorded.issue;
  }
  const created = await options.inner.record(report);
  const nowIso = new Date(options.clock.now()).toISOString();
  const reportDay = nowIso.slice(0, 10);
  const savedIssue = await options.db.transaction(async (tx) => {
    const result = await saveReport(tx, report, created, nowIso);
    if (result.changes > 0) {
      await incrementDailyLimit(tx, {
        day: reportDay,
        scope: 'all',
        reporterId: '',
        nowIso,
        createId: options.createId,
      });
      await incrementDailyLimit(tx, {
        day: reportDay,
        scope: 'reporter',
        reporterId: report.reporterId,
        nowIso,
        createId: options.createId,
      });
      return created;
    }
    const raced = await readBugReportRow(tx, report.id);
    return (raced === null ? null : issueFromRow(raced)) ?? created;
  });
  await mirrorRecordedToObjectStore(options, report, savedIssue, reportDay);
  return savedIssue;
}

export function createPostgresBugReportRecords(
  options: PostgresBugReportRecordsOptions
): BugReportRecords &
  Required<Pick<BugReportRecords, 'reserve'>> & {
    checkDb(): Promise<void>;
  } {
  const find = (id: string) => findInPostgres(options, id);
  const countOnDay = (day: string, reporterId: string) =>
    countOnDayInPostgres(options, day, reporterId);
  const checkDb = async (): Promise<void> => {
    await options.db.query(sql<{ alive: number }>`SELECT 1 AS alive`);
  };
  return {
    readForSubmission: () => ({ find, countOnDay }),
    reserve: (id) => reserveInPostgres(options, id),
    find,
    countOnDay,
    record: (report) => recordInPostgres(options, report),
    checkDb,
    check: async () => {
      await Promise.all([options.inner.check(), checkDb()]);
    },
  };
}
