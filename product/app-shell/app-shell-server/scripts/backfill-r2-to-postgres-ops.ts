import { assert } from '@platform/assert-shared/singleton';
import { readUtf8 } from '@platform/object-store-shared/helpers';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { mapSqlPerTable, runSqlChunks } from '@platform/sql-shared/sql-batches';
import {
  canonicalJson,
  sha256Hex,
} from '@platform/sync-engine-shared/canonical';
import {
  decompressRoomState,
  type KeptRoomRow,
  writeKeptRoomToSql,
} from '@product/spaces-shared/kept-rooms';

export type PrefixVerifyResult = {
  readonly prefix: 'rooms' | 'bug-reports';
  readonly r2Count: number;
  readonly pgCount: number;
  readonly missing: number;
  readonly mismatches: number;
  readonly dailyCountMismatches: number;
  readonly ok: boolean;
  readonly verifiedKeys: readonly string[];
};

type PgBugReportRow = {
  readonly report_id: string;
  readonly status: string;
  readonly content_sha256: string | null;
};

type PgDailyLimitRow = {
  readonly day: string;
  readonly scope: string;
  readonly reporter_id: string | null;
  readonly report_count: number | string;
};

type DailySets = {
  readonly allIds: Set<string>;
  readonly byReporter: Map<string, Set<string>>;
};

type ParsedReport = {
  readonly key: string;
  readonly reportId: string;
  readonly reporterId: string;
  readonly reportDay: string;
  readonly schemaVersion: string;
  readonly description: string;
  readonly reportedAt: string;
  readonly reportJson: string;
  readonly contentSha256: string;
  readonly issueId: string | null;
  readonly issueUrl: string | null;
  readonly issueLocation: string | null;
};

const ROOM_KEY_RE = /^rooms\/([^/]+)\/([^/]+)\.json$/;
const REPORT_KEY_RE = /^reports\/([^/]+)\/report\.json$/;
const RECEIPT_KEY_RE = /^reports\/([^/]+)\/receipt\.json$/;
const REPORT_MD_KEY_RE = /^reports\/([^/]+)\/report\.md$/;
const LIMIT_ALL_RE = /^limits\/(\d{4}-\d{2}-\d{2})\/all\/([^/]+)$/;
const LIMIT_REPORTER_RE =
  /^limits\/(\d{4}-\d{2}-\d{2})\/reporters\/([^/]+)\/([^/]+)$/;
const LIMIT_BASELINE_RE = /^limits\/(\d{4}-\d{2}-\d{2})\/baseline\.json$/;
const BINARY_SEGMENT_RE = /(?:^|\/)(?:screenshots|attachments)(?:\/|$)/;
const DELETE_BATCH_SIZE = 100;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isBinaryAssetKey(key: string): boolean {
  return BINARY_SEGMENT_RE.test(key);
}

function isMigratableRoomKey(key: string): boolean {
  return !isBinaryAssetKey(key) && ROOM_KEY_RE.test(key);
}

function isMigratableBugReportKey(key: string): boolean {
  if (isBinaryAssetKey(key)) return false;
  return (
    REPORT_KEY_RE.test(key) ||
    RECEIPT_KEY_RE.test(key) ||
    REPORT_MD_KEY_RE.test(key) ||
    LIMIT_ALL_RE.test(key) ||
    LIMIT_REPORTER_RE.test(key) ||
    LIMIT_BASELINE_RE.test(key) ||
    key === 'limits/epoch.json'
  );
}

function topicFromRoomKey(key: string): string | null {
  const match = ROOM_KEY_RE.exec(key);
  if (match?.[1] === undefined || match[2] === undefined) return null;
  return `${match[1]}:${match[2]}`;
}

function recordDay(
  days: Map<string, DailySets>,
  day: string,
  reportId: string,
  reporterId: string | null
): void {
  let sets = days.get(day);
  if (sets === undefined) {
    sets = { allIds: new Set(), byReporter: new Map() };
    days.set(day, sets);
  }
  sets.allIds.add(reportId);
  if (reporterId === null || reporterId.length === 0) return;
  let owned = sets.byReporter.get(reporterId);
  if (owned === undefined) {
    owned = new Set();
    sets.byReporter.set(reporterId, owned);
  }
  owned.add(reportId);
}

function readStringField(
  record: Record<string, unknown>,
  key: string
): string | null {
  const value = record[key];
  return typeof value === 'string' ? value : null;
}

function parseIssueFromReceipt(text: string | null) {
  if (text === null) return { id: null, url: null, location: null };
  const parsed: unknown = JSON.parse(text);
  const issue = isPlainRecord(parsed) ? parsed['issue'] : undefined;
  if (!isPlainRecord(issue)) return { id: null, url: null, location: null };
  return {
    id: readStringField(issue, 'id'),
    url: readStringField(issue, 'url'),
    location: readStringField(issue, 'location'),
  };
}

function parseBugReportObject(
  key: string,
  reportText: string,
  receiptText: string | null,
  fallbackNowIso: string
): ParsedReport {
  const parsed: unknown = JSON.parse(reportText);
  if (!isPlainRecord(parsed)) {
    throw new Error(`Invalid bug report JSON at ${key}`);
  }
  const reportId =
    readStringField(parsed, 'id') ?? REPORT_KEY_RE.exec(key)?.[1];
  const reporterId = readStringField(parsed, 'reporterId');
  assert.nonEmptyString(reportId, `missing report id at ${key}`);
  assert.nonEmptyString(reporterId, `missing reporterId at ${key}`);
  const reportedAt = readStringField(parsed, 'createdAt') ?? fallbackNowIso;
  const issue = parseIssueFromReceipt(receiptText);
  return {
    key,
    reportId,
    reporterId,
    reportDay: reportedAt.slice(0, 10),
    schemaVersion: readStringField(parsed, 'schema') ?? 'bug-report/v1',
    description: readStringField(parsed, 'description') ?? '',
    reportedAt,
    reportJson: JSON.stringify(parsed),
    contentSha256: sha256Hex(canonicalJson(parsed)),
    issueId: issue.id,
    issueUrl: issue.url,
    issueLocation: issue.location,
  };
}

function recordStringIds(
  dailySets: Map<string, DailySets>,
  day: string,
  ids: unknown,
  reporterId: string | null
): void {
  if (!Array.isArray(ids)) return;
  for (const id of ids) {
    if (typeof id === 'string') recordDay(dailySets, day, id, reporterId);
  }
}

async function mergeBaselineJson(
  store: ObjectStore,
  key: string,
  day: string,
  dailySets: Map<string, DailySets>
): Promise<void> {
  const text = await readUtf8(store, key);
  if (text === null) return;
  const parsed: unknown = JSON.parse(text);
  if (!isPlainRecord(parsed)) return;
  recordStringIds(dailySets, day, parsed['all'], null);
  const byReporter = parsed['byReporter'];
  if (!isPlainRecord(byReporter)) return;
  for (const [reporterId, ids] of Object.entries(byReporter)) {
    recordStringIds(dailySets, day, ids, reporterId);
  }
}

async function mergeLimitKeys(
  store: ObjectStore,
  allKeys: readonly string[],
  dailySets: Map<string, DailySets>
): Promise<void> {
  for (const key of allKeys) {
    if (isBinaryAssetKey(key)) continue;
    const allMatch = LIMIT_ALL_RE.exec(key);
    if (allMatch?.[1] && allMatch[2]) {
      recordDay(dailySets, allMatch[1], allMatch[2], null);
      continue;
    }
    const repMatch = LIMIT_REPORTER_RE.exec(key);
    if (repMatch?.[1] && repMatch[2] && repMatch[3]) {
      recordDay(dailySets, repMatch[1], repMatch[3], repMatch[2]);
      continue;
    }
    const baseMatch = LIMIT_BASELINE_RE.exec(key);
    if (baseMatch?.[1]) {
      await mergeBaselineJson(store, key, baseMatch[1], dailySets);
    }
  }
}

async function loadBugReportInputs(store: ObjectStore, nowIso: string) {
  const [rawReportKeys, rawLimitKeys] = await Promise.all([
    store.listKeys('reports/'),
    store.listKeys('limits/'),
  ]);
  const allKeys = [...rawReportKeys, ...rawLimitKeys].sort();
  const deletableKeys = allKeys.filter(isMigratableBugReportKey);
  const reportKeys = allKeys.filter(
    (key) => !isBinaryAssetKey(key) && REPORT_KEY_RE.test(key)
  );
  const receiptKeys = new Set(
    allKeys.filter((key) => !isBinaryAssetKey(key) && RECEIPT_KEY_RE.test(key))
  );
  const dailySets = new Map<string, DailySets>();
  const reports: ParsedReport[] = [];
  for (const key of reportKeys) {
    const id = REPORT_KEY_RE.exec(key)?.[1] ?? '';
    const receiptKey = `reports/${id}/receipt.json`;
    const [reportText, receiptText] = await Promise.all([
      readUtf8(store, key),
      receiptKeys.has(receiptKey) ? readUtf8(store, receiptKey) : null,
    ]);
    if (reportText === null) continue;
    const parsed = parseBugReportObject(key, reportText, receiptText, nowIso);
    reports.push(parsed);
    recordDay(dailySets, parsed.reportDay, parsed.reportId, parsed.reporterId);
  }
  await mergeLimitKeys(store, allKeys, dailySets);
  return { reportKeys, deletableKeys, reports, dailySets };
}

function flattenDailyRows(dailySets: Map<string, DailySets>) {
  const out: {
    readonly day: string;
    readonly scope: 'all' | 'reporter';
    readonly reporterId: string;
    readonly count: number;
  }[] = [];
  const days = [...dailySets.entries()].sort(([a], [b]) =>
    a.localeCompare(b, 'en')
  );
  for (const [day, sets] of days) {
    out.push({ day, scope: 'all', reporterId: '', count: sets.allIds.size });
    const reporters = [...sets.byReporter.entries()].sort(([a], [b]) =>
      a.localeCompare(b, 'en')
    );
    for (const [reporterId, ids] of reporters) {
      out.push({ day, scope: 'reporter', reporterId, count: ids.size });
    }
  }
  return out;
}

async function listRoomKeys(store: ObjectStore): Promise<readonly string[]> {
  return (await store.listKeys('rooms/')).filter(isMigratableRoomKey).sort();
}

export async function copyRoomsToPostgres(args: {
  readonly db: SqlClient;
  readonly store: ObjectStore;
  readonly nowIso: string;
  readonly createId: () => string;
}): Promise<number> {
  const keys = await listRoomKeys(args.store);
  const items: { topic: string; state: Record<string, unknown> }[] = [];
  for (const key of keys) {
    const topic = topicFromRoomKey(key);
    const text = topic === null ? null : await readUtf8(args.store, key);
    if (topic === null || text === null) continue;
    const parsed: unknown = JSON.parse(text);
    if (!isPlainRecord(parsed)) {
      throw new Error(`Invalid kept room JSON at ${key}`);
    }
    items.push({ topic, state: parsed });
  }
  await args.db.transaction((tx) =>
    mapSqlPerTable(items, (item) =>
      writeKeptRoomToSql(tx, {
        topic: item.topic,
        state: item.state,
        nowIso: args.nowIso,
        createId: args.createId,
      })
    )
  );
  return items.length;
}

async function checkRoomRow(
  store: ObjectStore,
  key: string,
  row: KeptRoomRow | undefined
): Promise<'ok' | 'missing' | 'mismatch'> {
  if (row === undefined) return 'missing';
  const text = await readUtf8(store, key);
  if (text === null) return 'missing';
  const parsed: unknown = JSON.parse(text);
  if (!isPlainRecord(parsed)) return 'mismatch';
  const expectedSha = sha256Hex(canonicalJson(parsed));
  try {
    const decoded = await decompressRoomState(row, { verifyHash: true });
    return row.content_sha256 === expectedSha &&
      sha256Hex(canonicalJson(decoded)) === expectedSha
      ? 'ok'
      : 'mismatch';
  } catch {
    return 'mismatch';
  }
}

export async function verifyRooms(args: {
  readonly db: SqlClient;
  readonly store: ObjectStore;
}): Promise<PrefixVerifyResult> {
  const keys = await listRoomKeys(args.store);
  const pgRows = await args.db.query(
    sql<KeptRoomRow>`SELECT topic, space_id, format_version, state_compressed, uncompressed_bytes, content_sha256, archived_at, erased_at
      FROM spaces_kept_rooms
      WHERE deleted_at IS NULL`
  );
  const pgByTopic = new Map(pgRows.map((row) => [row.topic, row]));
  let missing = 0;
  let mismatches = 0;
  for (const key of keys) {
    const topic = topicFromRoomKey(key);
    const status = await checkRoomRow(
      args.store,
      key,
      topic === null ? undefined : pgByTopic.get(topic)
    );
    if (status === 'missing') missing += 1;
    if (status === 'mismatch') mismatches += 1;
  }
  const ok = keys.length === pgRows.length && missing === 0 && mismatches === 0;
  return {
    prefix: 'rooms',
    r2Count: keys.length,
    pgCount: pgRows.length,
    missing,
    mismatches,
    dailyCountMismatches: 0,
    ok,
    verifiedKeys: ok ? keys : [],
  };
}

type CopyReports = {
  readonly db: SqlClient;
  readonly store: ObjectStore;
  readonly nowIso: string;
  readonly createId: () => string;
};
export async function copyBugReportsToPostgres(
  args: CopyReports
): Promise<{ readonly reports: number; readonly dailyLimits: number }> {
  const { reports, dailySets } = await loadBugReportInputs(
    args.store,
    args.nowIso
  );
  const dailyRows = flattenDailyRows(dailySets);
  await args.db.transaction(async (tx) => {
    await mapSqlPerTable(reports, (report) =>
      tx.run(reportInsert(report, args.nowIso))
    );
    await mapSqlPerTable(dailyRows, (row) =>
      tx.run(
        sql`INSERT INTO bug_report_daily_limits (
            id, created_at, updated_at, deleted_at,
            day, scope, reporter_id, report_count, baseline_synced_at
          ) VALUES (
            ${args.createId()}, ${args.nowIso}, ${args.nowIso}, NULL,
            ${row.day}, ${row.scope}, ${row.reporterId}, ${row.count}, ${args.nowIso}
          )
          ON CONFLICT (day, scope, reporter_id) DO UPDATE SET
            report_count = ${row.count},
            baseline_synced_at = ${args.nowIso},
            updated_at = ${args.nowIso},
            deleted_at = NULL`
      )
    );
  });
  return { reports: reports.length, dailyLimits: dailyRows.length };
}

function countDailyMismatches(
  expected: ReturnType<typeof flattenDailyRows>,
  actualRows: readonly PgDailyLimitRow[]
): number {
  const actual = new Map(
    actualRows.map((row) => [
      `${row.day}\0${row.scope}\0${row.reporter_id ?? ''}`,
      Number(row.report_count),
    ])
  );
  let mismatches = 0;
  const expectedKeys = new Set<string>();
  for (const row of expected) {
    const key = `${row.day}\0${row.scope}\0${row.reporterId}`;
    expectedKeys.add(key);
    if (actual.get(key) !== row.count) mismatches += 1;
  }
  for (const key of actual.keys()) {
    if (!expectedKeys.has(key)) mismatches += 1;
  }
  return mismatches;
}

export async function verifyBugReports(args: {
  readonly db: SqlClient;
  readonly store: ObjectStore;
  readonly nowIso: string;
}): Promise<PrefixVerifyResult> {
  const { reportKeys, deletableKeys, reports, dailySets } =
    await loadBugReportInputs(args.store, args.nowIso);
  const [pgReports, pgDaily] = await Promise.all([
    args.db.query(
      sql<PgBugReportRow>`SELECT report_id, status, content_sha256
        FROM bug_reports
        WHERE status = ${'recorded'} AND deleted_at IS NULL`
    ),
    args.db.query(
      sql<PgDailyLimitRow>`SELECT day, scope, reporter_id, report_count
        FROM bug_report_daily_limits
        WHERE deleted_at IS NULL`
    ),
  ]);
  const pgById = new Map(pgReports.map((row) => [row.report_id, row]));
  let missing = 0;
  let mismatches = 0;
  for (const report of reports) {
    const row = pgById.get(report.reportId);
    if (row === undefined) missing += 1;
    else if (row.content_sha256 !== report.contentSha256) mismatches += 1;
  }
  const dailyCountMismatches = countDailyMismatches(
    flattenDailyRows(dailySets),
    pgDaily
  );
  const ok =
    reportKeys.length === pgReports.length &&
    missing === 0 &&
    mismatches === 0 &&
    dailyCountMismatches === 0;
  return {
    prefix: 'bug-reports',
    r2Count: reportKeys.length,
    pgCount: pgReports.length,
    missing,
    mismatches,
    dailyCountMismatches,
    ok,
    verifiedKeys: ok ? deletableKeys : [],
  };
}

export async function deleteVerifiedKeys(
  store: ObjectStore,
  keys: readonly string[]
): Promise<number> {
  for (const key of keys) {
    assert.ok(
      !isBinaryAssetKey(key),
      `refusing to delete binary upload key: ${key}`
    );
    assert.ok(
      isMigratableRoomKey(key) || isMigratableBugReportKey(key),
      `refusing to delete unexpected key: ${key}`
    );
  }
  await runSqlChunks(keys, DELETE_BATCH_SIZE, (chunk) =>
    store.deleteMany(chunk)
  );
  return keys.length;
}

function reportInsert(report: ParsedReport, nowIso: string) {
  return sql`INSERT INTO bug_reports (
            id, created_at, updated_at, deleted_at,
            report_id, reporter_id, report_day, status,
            schema_version, description, reported_at, report_json,
            issue_id, issue_url, issue_location,
            reservation_owner, reservation_expires_at, content_sha256
          ) VALUES (
            ${report.reportId}, ${nowIso}, ${nowIso}, NULL,
            ${report.reportId}, ${report.reporterId}, ${report.reportDay}, ${'recorded'},
            ${report.schemaVersion}, ${report.description}, ${report.reportedAt}, ${report.reportJson},
            ${report.issueId}, ${report.issueUrl}, ${report.issueLocation},
            NULL, NULL, ${report.contentSha256}
          )
          ON CONFLICT (report_id) DO UPDATE SET
            reporter_id = ${report.reporterId},
            report_day = ${report.reportDay},
            status = ${'recorded'},
            schema_version = ${report.schemaVersion},
            description = ${report.description},
            reported_at = ${report.reportedAt},
            report_json = ${report.reportJson},
            issue_id = COALESCE(${report.issueId}, bug_reports.issue_id),
            issue_url = COALESCE(${report.issueUrl}, bug_reports.issue_url),
            issue_location = COALESCE(${report.issueLocation}, bug_reports.issue_location),
            content_sha256 = ${report.contentSha256},
            updated_at = ${nowIso},
            deleted_at = NULL`;
}
