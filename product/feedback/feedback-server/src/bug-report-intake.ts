import { assert } from '@platform/assert-shared/singleton';
import type { Clock } from '@platform/clock-shared/types';
import type {
  Attachment,
  AttachmentFile,
} from '@product/feedback-shared/attachments';
import {
  attachmentName,
  attachmentType,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS,
} from '@product/feedback-shared/attachments';
import {
  DAILY_BUG_REPORT_LIMIT,
  type DailyBugReportLimit,
  readBugReportSubmission,
} from '@product/feedback-shared/bug-report';
import type { Screenshot } from '@product/feedback-shared/screenshots';
import {
  MAX_SCREENSHOT_BYTES,
  MAX_SCREENSHOTS,
  pictureType,
} from '@product/feedback-shared/screenshots';
import type {
  BugReport,
  BugReportFiles,
  BugReportRecords,
  BugReportStore,
  BugReportSubmission,
  DailyBugReports,
} from '@product/feedback-shared/types';
import { isRecord } from './json-records';

const DAILY_BUG_REPORT_CEILING = 500;

export type IntakeOptions = {
  readonly requestScope?: object;
  readonly store: BugReportStore;
  readonly clock: Clock;
  readonly reportsUrl: string;
  readonly onFailure?: (error: unknown) => void;
};

export type IntakeOutcome =
  | { readonly status: 200 | 201; readonly id: string }
  | { readonly status: 400 | 409 | 429 | 503; readonly error: string };

type Picture = { readonly contentType: string; readonly bytes: Uint8Array };

const JSON_TYPE = 'application/json';
const STORED_ATTACHMENT_TYPE = 'application/octet-stream';

async function readPictures(form: FormData): Promise<readonly Picture[]> {
  const files = form.getAll('screenshot');
  if (files.length > MAX_SCREENSHOTS) throw new Error('Too many screenshots');
  const pictures: Picture[] = [];
  for (const file of files) {
    if (typeof file === 'string' || file.size > MAX_SCREENSHOT_BYTES)
      throw new Error('Invalid screenshot');
    const buffer = await file.arrayBuffer();
    if (buffer.byteLength > MAX_SCREENSHOT_BYTES)
      throw new Error('Invalid screenshot');
    assert.inRange(
      buffer.byteLength,
      0,
      MAX_SCREENSHOT_BYTES,
      'screenshot byteLength must not exceed MAX_SCREENSHOT_BYTES'
    );
    const bytes = new Uint8Array(buffer, 0, buffer.byteLength);
    const contentType = pictureType(bytes);
    if (contentType === null) throw new Error('Invalid screenshot');
    pictures.push({ contentType, bytes });
  }
  return pictures;
}

async function readAttachments(
  form: FormData
): Promise<readonly AttachmentFile[]> {
  const files = form.getAll('attachment');
  if (files.length > MAX_ATTACHMENTS) throw new Error('Too many attachments');
  const attachments: AttachmentFile[] = [];
  for (const file of files) {
    if (typeof file === 'string' || file.size > MAX_ATTACHMENT_BYTES)
      throw new Error('Invalid attachment');
    const buffer = await file.arrayBuffer();
    if (buffer.byteLength > MAX_ATTACHMENT_BYTES)
      throw new Error('Invalid attachment');
    assert.inRange(
      buffer.byteLength,
      0,
      MAX_ATTACHMENT_BYTES,
      'attachment byteLength must not exceed MAX_ATTACHMENT_BYTES'
    );
    attachments.push({
      name: attachmentName(file.name),
      contentType: attachmentType(file.type),
      bytes: new Uint8Array(buffer, 0, buffer.byteLength),
    });
  }
  return attachments;
}

async function readSubmission(
  form: FormData
): Promise<{ submission: BugReportSubmission; files: BugReportFiles }> {
  const report = form.get('report');
  if (typeof report !== 'string') throw new Error('Missing bug report');
  return {
    submission: readBugReportSubmission(JSON.parse(report)),
    files: {
      pictures: await readPictures(form),
      attachments: await readAttachments(form),
    },
  };
}

async function keptSender(
  store: BugReportStore,
  id: string
): Promise<string | null> {
  const kept = await store.attachments.get(id, 'report.json');
  if (!kept) return null;
  const keptReport: unknown = JSON.parse(await new Response(kept.body).text());
  const reporterId = isRecord(keptReport)
    ? keptReport['reporterId']
    : undefined;
  if (typeof reporterId !== 'string')
    throw new Error('Kept bug report has no reporter');
  return reporterId;
}

async function alreadyReceived(
  store: BugReportStore,
  submission: BugReportSubmission,
  records: Pick<BugReportRecords, 'find'>
): Promise<IntakeOutcome | null> {
  const [found, kept] = await Promise.all([
    records.find(submission.id),
    keptSender(store, submission.id),
  ]);
  const sender = found?.reporterId ?? null;
  if (sender === submission.reporterId)
    return { status: 200, id: submission.id };
  const used = sender ?? kept;
  return used !== null && used !== submission.reporterId
    ? { status: 409, error: 'Bug report id already used' }
    : null;
}

type DailyLimitInput = DailyBugReportLimit | Promise<DailyBugReportLimit>;

function screenshotList(
  reportsUrl: string,
  id: string,
  pictures: readonly Picture[]
): readonly Screenshot[] {
  return pictures.map((picture, index) => ({
    contentType: picture.contentType,
    size: picture.bytes.byteLength,
    url: `${reportsUrl}/${id}/screenshots/${index + 1}`,
  }));
}

function attachmentList(
  reportsUrl: string,
  id: string,
  files: readonly AttachmentFile[]
): readonly Attachment[] {
  return files.map((file, index) => ({
    name: file.name,
    contentType: file.contentType,
    size: file.bytes.byteLength,
    url: `${reportsUrl}/${id}/attachments/${index + 1}`,
  }));
}

async function storePictures(
  options: IntakeOptions,
  id: string,
  pictures: readonly Picture[]
): Promise<void> {
  await Promise.all(
    pictures.map(async (picture, index): Promise<void> => {
      const slot = index + 1;
      await options.store.attachments.put(
        id,
        `screenshots/${slot}`,
        picture.bytes,
        picture.contentType
      );
    })
  );
}

async function storeAttachments(
  options: IntakeOptions,
  id: string,
  files: readonly AttachmentFile[]
): Promise<void> {
  await Promise.all(
    files.map(async (file, index): Promise<void> => {
      const slot = index + 1;
      await options.store.attachments.put(
        id,
        `attachments/${slot}`,
        file.bytes,
        STORED_ATTACHMENT_TYPE
      );
    })
  );
}

export function refuseOverLimit(
  limit: DailyBugReportLimit,
  counted: DailyBugReports
): IntakeOutcome | null {
  if (limit === null) return null;
  if (limit === 'unknown' && counted.fromDevice >= DAILY_BUG_REPORT_LIMIT)
    return { status: 503, error: 'Bug report sender cannot be checked now' };
  if (limit !== 'unknown' && counted.fromDevice >= limit)
    return { status: 429, error: 'Daily bug report limit reached' };
  if (counted.total >= DAILY_BUG_REPORT_CEILING)
    return { status: 503, error: 'Bug reports cannot be received right now' };
  return null;
}

async function overLimit(
  options: IntakeOptions,
  reporterId: string,
  dailyLimit: DailyLimitInput,
  records: Pick<BugReportRecords, 'countOnDay'>
): Promise<IntakeOutcome | null> {
  if (dailyLimit === null) return null;
  const day = new Date(options.clock.now()).toISOString().slice(0, 10);
  if (typeof dailyLimit !== 'object') {
    return refuseOverLimit(
      dailyLimit,
      await records.countOnDay(day, reporterId)
    );
  }
  const countedPromise = records.countOnDay(day, reporterId);
  const limitPromise = dailyLimit;
  countedPromise.catch(() => undefined);
  limitPromise.catch(() => undefined);
  const first = await Promise.race([
    limitPromise.then(
      (limit) => ({ kind: 'limit' as const, ok: true as const, limit }),
      (error: unknown) => ({
        kind: 'limit' as const,
        ok: false as const,
        error,
      })
    ),
    countedPromise.then(
      (counted) => ({ kind: 'count' as const, ok: true as const, counted }),
      (error: unknown) => ({
        kind: 'count' as const,
        ok: false as const,
        error,
      })
    ),
  ]);
  if (first.kind === 'limit') {
    if (!first.ok) throw first.error;
    if (first.limit === null) return null;
    return refuseOverLimit(first.limit, await countedPromise);
  }
  if (!first.ok) {
    const limit = await limitPromise;
    if (limit === null) return null;
    throw first.error;
  }
  if (
    first.counted.fromDevice < DAILY_BUG_REPORT_LIMIT &&
    first.counted.total < DAILY_BUG_REPORT_CEILING
  ) {
    return null;
  }
  return refuseOverLimit(await limitPromise, first.counted);
}

const IN_PROGRESS: IntakeOutcome = {
  status: 503,
  error: 'Bug report reception in progress',
};

async function receiveReserved(
  options: IntakeOptions,
  input: Awaited<ReturnType<typeof readSubmission>>,
  limit: DailyLimitInput,
  assertCurrent: () => void
): Promise<IntakeOutcome> {
  const { submission } = input;
  const records =
    options.store.records.readForSubmission?.() ?? options.store.records;
  const limitCheck = overLimit(options, submission.reporterId, limit, records);
  limitCheck.catch(() => undefined);
  const reservation = await options.store.records.reserve?.(submission.id);
  if (reservation === null) return IN_PROGRESS;
  try {
    return await receive(options, input, {
      records,
      limitCheck,
      assertCurrent,
    });
  } finally {
    await reservation?.release();
  }
}

async function receive(
  options: IntakeOptions,
  { submission, files }: Awaited<ReturnType<typeof readSubmission>>,
  checks: {
    readonly records: Pick<BugReportRecords, 'find'>;
    readonly limitCheck: Promise<IntakeOutcome | null>;
    readonly assertCurrent: () => void;
  }
): Promise<IntakeOutcome> {
  const { records, limitCheck, assertCurrent } = checks;
  const received = await alreadyReceived(options.store, submission, records);
  if (received) return received;
  const refused = await limitCheck;
  if (refused) return refused;
  assertCurrent();
  const report: BugReport = {
    ...submission,
    screenshots: screenshotList(
      options.reportsUrl,
      submission.id,
      files.pictures
    ),
    attachments: attachmentList(
      options.reportsUrl,
      submission.id,
      files.attachments
    ),
  };
  await Promise.all([
    storePictures(options, submission.id, files.pictures),
    storeAttachments(options, submission.id, files.attachments),
    options.store.attachments.put(
      report.id,
      'report.json',
      new TextEncoder().encode(JSON.stringify(report)),
      JSON_TYPE
    ),
  ]);
  assertCurrent();
  await options.store.records.record(report);
  return { status: 201, id: report.id };
}

type Receipts = Map<
  string,
  { reporterId: string; outcome: Promise<IntakeOutcome> }
>;
const pendingByScope = new WeakMap<object, Map<string, number>>();
const REQUEST_LEASE_MS = 5 * 60_000;

function claim(scope: object, id: string, clock: Clock) {
  const now = clock.now();
  const active = pendingByScope.get(scope) ?? new Map<string, number>();
  pendingByScope.set(scope, active);
  for (const [key, until] of active) if (until <= now) active.delete(key);
  if (active.has(id)) return null;
  const deadline = now + REQUEST_LEASE_MS;
  active.set(id, deadline);
  return {
    assertCurrent() {
      if (active.get(id) !== deadline || clock.now() >= deadline)
        throw new Error('Bug report claim expired');
    },
    release() {
      if (active.get(id) === deadline) active.delete(id);
    },
  };
}

export function createBugReportIntake(options: IntakeOptions) {
  const receiving: Receipts = new Map();
  return async (
    form: FormData,
    dailyLimit: DailyLimitInput = DAILY_BUG_REPORT_LIMIT
  ): Promise<IntakeOutcome> => {
    let input: Awaited<ReturnType<typeof readSubmission>>;
    try {
      input = await readSubmission(form);
    } catch {
      void Promise.resolve(dailyLimit).catch(() => undefined);
      return { status: 400, error: 'Invalid bug report' };
    }
    const { id, reporterId } = input.submission;
    const inFlight = receiving.get(id);
    if (inFlight) {
      if (inFlight.reporterId === reporterId) {
        void Promise.resolve(dailyLimit).catch(() => undefined);
        return inFlight.outcome;
      }
      await inFlight.outcome;
      if (receiving.has(id)) {
        void Promise.resolve(dailyLimit).catch(() => undefined);
        return IN_PROGRESS;
      }
    }
    const lease = claim(
      options.requestScope ?? options.store,
      id,
      options.clock
    );
    if (!lease) {
      void Promise.resolve(dailyLimit).catch(() => undefined);
      return IN_PROGRESS;
    }
    const outcome = receiveReserved(
      options,
      input,
      dailyLimit,
      lease.assertCurrent
    )
      .catch((error: unknown): IntakeOutcome => {
        options.onFailure?.(error);
        return {
          status: 503,
          error: 'Bug reports cannot be received right now',
        };
      })
      .finally(() => {
        lease.release();
        receiving.delete(id);
      });
    receiving.set(id, { reporterId, outcome });
    return outcome;
  };
}
