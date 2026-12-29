import type { Clock } from '@platform/clock-shared/types';
import { readUtf8, writeUtf8 } from '@platform/object-store-shared/helpers';
import type { ObjectStore } from '@platform/object-store-shared/interface';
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
import { isRecord } from './json-records';

const JSON_TYPE = 'application/json';
const DAY_FORMAT = /^\d{4}-\d{2}-\d{2}$/;
const RESERVATION_MS = 5 * 60_000;

type DayBaseline = {
  readonly day: string;
  readonly all: readonly string[];
  readonly byReporter: Readonly<Record<string, readonly string[]>>;
};

type IndexedInnerRecords = BugReportRecords & {
  listOnDay(day: string): Promise<readonly DayBugReportEntry[]>;
};

type IndexedBugReportRecordsOptions = {
  readonly inner: IndexedInnerRecords;
  readonly store: ObjectStore;
  readonly clock: Clock;
  readonly createId: () => string;
  readonly onIndexError?: (error: unknown) => void;
};

function receiptKey(id: string): string {
  return `reports/${id}/receipt.json`;
}

function reportKey(id: string): string {
  return `reports/${id}/report.json`;
}

function epochKey(): string {
  return 'limits/epoch.json';
}

function baselineKey(day: string): string {
  return `limits/${day}/baseline.json`;
}

function reporterDayPrefix(day: string, reporterId: string): string {
  return `limits/${day}/reporters/${reporterId}/`;
}

function allDayPrefix(day: string): string {
  return `limits/${day}/all/`;
}

function keySuffix(key: string, prefix: string): string {
  return key.startsWith(prefix) ? key.slice(prefix.length) : key;
}

function optionalString(value: unknown): string | undefined | null {
  if (value === undefined) return undefined;
  return typeof value === 'string' ? value : null;
}

function parseCreatedIssue(value: unknown): CreatedIssue | null {
  if (!isRecord(value)) return null;
  const id = value['id'];
  const url = optionalString(value['url']);
  const location = optionalString(value['location']);
  if (typeof id !== 'string' || url === null || location === null) return null;
  return {
    id,
    ...(url !== undefined ? { url } : {}),
    ...(location !== undefined ? { location } : {}),
  };
}

function parseReceipt(text: string): ReceivedBugReport | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed)) return null;
    const reporterId = parsed['reporterId'];
    const issue = parseCreatedIssue(parsed['issue']);
    if (typeof reporterId !== 'string' || issue === null) return null;
    return { reporterId, issue };
  } catch {
    return null;
  }
}

function parseEpochDay(text: string | null): string | null {
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    const day = isRecord(parsed) ? parsed['day'] : undefined;
    return typeof day === 'string' && DAY_FORMAT.test(day) ? day : null;
  } catch {
    return null;
  }
}

function stringList(value: unknown): readonly string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    out.push(item);
  }
  return out;
}

function parseBaseline(
  text: string | null,
  expectedDay: string
): DayBaseline | null {
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed) || parsed['day'] !== expectedDay) return null;
    const all = stringList(parsed['all']);
    const rawByReporter = parsed['byReporter'];
    if (all === null || !isRecord(rawByReporter)) return null;
    const byReporter: Record<string, readonly string[]> = {};
    for (const [reporterId, ids] of Object.entries(rawByReporter)) {
      const list = stringList(ids);
      if (list === null) return null;
      byReporter[reporterId] = list;
    }
    return { day: expectedDay, all, byReporter };
  } catch {
    return null;
  }
}

function buildBaseline(
  day: string,
  entries: readonly DayBugReportEntry[]
): DayBaseline {
  const all = new Set<string>();
  const byReporter = new Map<string, Set<string>>();
  for (const entry of entries) {
    all.add(entry.id);
    if (entry.reporterId !== null) {
      let owned = byReporter.get(entry.reporterId);
      if (!owned) {
        owned = new Set();
        byReporter.set(entry.reporterId, owned);
      }
      owned.add(entry.id);
    }
  }
  return {
    day,
    all: [...all],
    byReporter: Object.fromEntries(
      [...byReporter.entries()].map(([reporterId, ids]) => [
        reporterId,
        [...ids],
      ])
    ),
  };
}

function countWithBaseline(args: {
  readonly baseline: DayBaseline;
  readonly reporterId: string;
  readonly reporterKeys: readonly string[];
  readonly allKeys: readonly string[];
  readonly day: string;
}): DailyBugReports {
  const allPrefix = allDayPrefix(args.day);
  const repPrefix = reporterDayPrefix(args.day, args.reporterId);
  const totalIds = new Set<string>(args.baseline.all);
  for (const key of args.allKeys) totalIds.add(keySuffix(key, allPrefix));
  const ownIds = new Set<string>(
    args.baseline.byReporter[args.reporterId] ?? []
  );
  for (const key of args.reporterKeys) ownIds.add(keySuffix(key, repPrefix));
  return { fromDevice: ownIds.size, total: totalIds.size };
}

async function bestEffort(
  work: () => Promise<unknown>,
  onIndexError?: (error: unknown) => void
): Promise<void> {
  try {
    await work();
  } catch (error) {
    onIndexError?.(error);
  }
}

async function findIndexed(
  options: IndexedBugReportRecordsOptions,
  id: string,
  innerFind: (reportId: string) => Promise<ReceivedBugReport | null>
): Promise<ReceivedBugReport | null> {
  if (!BUG_REPORT_ID.test(id)) return null;
  const [receiptText, hasReport] = await Promise.all([
    readUtf8(options.store, receiptKey(id)),
    options.store.head(reportKey(id)),
  ]);
  const cached = receiptText === null ? null : parseReceipt(receiptText);
  if (cached !== null) return cached;
  if (!hasReport) return null;
  const found = await innerFind(id);
  if (found !== null) {
    await bestEffort(
      () =>
        writeUtf8(
          options.store,
          receiptKey(id),
          JSON.stringify(found),
          JSON_TYPE
        ),
      options.onIndexError
    );
  }
  return found;
}

async function reserveIndexed(
  { store, clock, createId, onIndexError }: IndexedBugReportRecordsOptions,
  id: string
): Promise<BugReportReservation | null> {
  const prefix = `reports/${id}/reservations/`;
  const now = clock.now();
  const own = `${now + RESERVATION_MS}-${createId()}`;
  const release = (): Promise<void> =>
    bestEffort(() => store.delete(prefix + own), onIndexError);
  const isTakenByAnother = (key: string): boolean => {
    const name = keySuffix(key, prefix);
    return name !== own && Number(name.split('-', 1)[0]) > now;
  };
  try {
    await writeUtf8(store, prefix + own, '', 'text/plain');
    const reserved = await store.listKeys(prefix);
    if (!reserved.some(isTakenByAnother)) return { release };
  } catch (error) {
    await release();
    throw error;
  }
  await release();
  return null;
}

async function countIndexedOnDay(
  options: IndexedBugReportRecordsOptions,
  day: string,
  reporterId: string
): Promise<DailyBugReports> {
  if (!DAY_FORMAT.test(day)) return options.inner.countOnDay(day, reporterId);
  const [baselineText, epochText, reporterKeys, allKeys] = await Promise.all([
    readUtf8(options.store, baselineKey(day)),
    readUtf8(options.store, epochKey()),
    options.store.listKeys(reporterDayPrefix(day, reporterId)),
    options.store.listKeys(allDayPrefix(day)),
  ]);
  const existingBaseline = parseBaseline(baselineText, day);
  if (existingBaseline !== null) {
    return countWithBaseline({
      baseline: existingBaseline,
      reporterId,
      reporterKeys,
      allKeys,
      day,
    });
  }
  const epochDay = parseEpochDay(epochText);
  if (epochDay !== null && day > epochDay) {
    return { fromDevice: reporterKeys.length, total: allKeys.length };
  }
  const entries = await options.inner.listOnDay(day);
  const baseline = buildBaseline(day, entries);
  await bestEffort(
    () =>
      Promise.all([
        writeUtf8(
          options.store,
          baselineKey(day),
          JSON.stringify(baseline),
          JSON_TYPE
        ),
        ...(epochDay === null
          ? [
              writeUtf8(
                options.store,
                epochKey(),
                JSON.stringify({ day }),
                JSON_TYPE
              ),
            ]
          : []),
      ]),
    options.onIndexError
  );
  return countWithBaseline({
    baseline,
    reporterId,
    reporterKeys,
    allKeys,
    day,
  });
}

async function recordIndexed(
  options: IndexedBugReportRecordsOptions,
  report: BugReport
): Promise<CreatedIssue> {
  const created = await options.inner.record(report);
  const day = new Date(options.clock.now()).toISOString().slice(0, 10);
  const receipt: ReceivedBugReport = {
    reporterId: report.reporterId,
    issue: created,
  };
  await bestEffort(
    () =>
      Promise.all([
        writeUtf8(
          options.store,
          receiptKey(report.id),
          JSON.stringify(receipt),
          JSON_TYPE
        ),
        writeUtf8(
          options.store,
          `${reporterDayPrefix(day, report.reporterId)}${report.id}`,
          '',
          'text/plain'
        ),
        writeUtf8(
          options.store,
          `${allDayPrefix(day)}${report.id}`,
          '',
          'text/plain'
        ),
      ]),
    options.onIndexError
  );
  return created;
}

export function createIndexedBugReportRecords(
  options: IndexedBugReportRecordsOptions
): BugReportRecords & Required<Pick<BugReportRecords, 'reserve'>> {
  const countOnDay = (day: string, reporterId: string) =>
    countIndexedOnDay(options, day, reporterId);
  return {
    readForSubmission(): Pick<BugReportRecords, 'find' | 'countOnDay'> {
      let innerSub: Pick<BugReportRecords, 'find' | 'countOnDay'> | undefined;
      const getInnerSub = () =>
        (innerSub ??= options.inner.readForSubmission?.() ?? options.inner);
      return {
        find: (id) =>
          findIndexed(options, id, (reportId) => getInnerSub().find(reportId)),
        countOnDay,
      };
    },
    reserve: (id) => reserveIndexed(options, id),
    find: (id) =>
      findIndexed(options, id, (reportId) => options.inner.find(reportId)),
    countOnDay,
    record: (report) => recordIndexed(options, report),
    check: () => options.inner.check(),
  };
}
