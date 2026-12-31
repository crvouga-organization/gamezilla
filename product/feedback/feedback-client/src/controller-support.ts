import { assert } from '@platform/assert-shared/singleton';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type { DebugBuffer } from '@product/feedback-shared/debug-buffer';
import { collectDiagnostics } from '@product/feedback-shared/diagnostics';
import type {
  ImageNormalizationPort,
  ScreenshotAnnotationMark,
  ScreenshotPort,
  VideoCompressionPort,
} from '@product/feedback-shared/evidence';
import type { ScreenshotFile } from '@product/feedback-shared/screenshots';
import type {
  BugReportAnnotation,
  BugReportSubject,
  DebugEvent,
  DiagnosticProvider,
  FeedbackCategory,
} from '@product/feedback-shared/types';
import type { BugReportNotice } from './copy';
import { draftAttachmentViews } from './draft-files';
import { readMediaBatch } from './media-bytes';
import type { ConnectionPort } from './ports';
import type { SendBugReport, SendOutcome } from './sender';
import type { BugReportStorage, Draft, KeptBugReport } from './storage';

const MAX_KEPT_EVENTS = 300;

type BugReportPhase = 'draft' | 'sending' | 'done';

export type BugReportState = {
  readonly open: boolean;
  readonly picking: boolean;
  readonly annotatingId: string | null;
  readonly phase: BugReportPhase;
  readonly description: string;
  readonly category: FeedbackCategory | null;
  readonly annotations: readonly BugReportAnnotation[];
  readonly screenshots: readonly {
    readonly id: string;
    readonly url: string | null;
    readonly annotated?: boolean;
  }[];
  readonly attachments: readonly {
    readonly id: string;
    readonly name: string;
    readonly size: number;
  }[];
  readonly adding: number;
  readonly capturing: boolean;
  readonly compressing: boolean;
  readonly notice: BugReportNotice | null;
  readonly waiting: number;
};

export type BugReportControllerOptions = {
  readonly storage: BugReportStorage;
  readonly send: SendBugReport;
  readonly screenshot: ScreenshotPort;
  readonly normalizeImage?: ImageNormalizationPort | undefined;
  readonly compressVideo?: VideoCompressionPort | undefined;
  readonly connection: ConnectionPort;
  readonly debug: DebugBuffer;
  readonly providers: () => readonly DiagnosticProvider[];
  readonly clock: Clock;
  readonly timers: Timers;
  readonly createId: () => string;
};

export const INITIAL_BUG_REPORT_STATE: BugReportState = {
  open: false,
  picking: false,
  annotatingId: null,
  phase: 'draft',
  description: '',
  category: null,
  annotations: [],
  screenshots: [],
  attachments: [],
  adding: 0,
  capturing: false,
  compressing: false,
  notice: null,
  waiting: 0,
};

export function hasStartedDraft(draft: Draft): boolean {
  return (
    draft.description.trim() !== '' ||
    draft.screenshotRemoved === true ||
    draft.attachments.length > 0 ||
    draft.screenshots.some((screenshot) => !screenshot.auto) ||
    (draft.annotations?.length ?? 0) > 0 ||
    draft.category != null
  );
}

export type ActiveScreenshotCapture = {
  readonly promise: Promise<ScreenshotFile | null>;
  readonly abort: () => void;
};

export function startScreenshotCapture(args: {
  readonly screenshot: ScreenshotPort;
  readonly timers: Timers;
  readonly deadlineMs: number;
  readonly highlight?: BugReportSubject['box'] | undefined;
  readonly marks?: readonly ScreenshotAnnotationMark[] | undefined;
}): ActiveScreenshotCapture {
  const controller = new AbortController();
  let taking: Promise<ScreenshotFile | null>;
  try {
    taking = Promise.resolve(
      args.screenshot.capture({
        ...(args.highlight ? { highlight: args.highlight } : {}),
        ...(args.marks ? { marks: args.marks } : {}),
        signal: controller.signal,
      })
    );
  } catch {
    return { promise: Promise.resolve(null), abort: () => undefined };
  }
  const promise = new Promise<ScreenshotFile | null>((resolve) => {
    const handle = args.timers.setTimeout(
      () => controller.abort(),
      args.deadlineMs
    );
    const finish = (value: ScreenshotFile | null): void => {
      args.timers.clearTimeout(handle);
      resolve(value);
    };
    controller.signal.addEventListener('abort', () => finish(null), {
      once: true,
    });
    taking.then(finish, () => finish(null));
  });
  return { promise, abort: () => controller.abort() };
}

export class DraftSaveDebounce {
  private dirty = false;
  private timer: unknown = null;

  constructor(
    private readonly timers: Timers,
    private readonly delayMs: number,
    private readonly onFlush: () => void
  ) {}

  schedule(): void {
    assert.nonNegative(
      this.delayMs,
      'draft save debounce delay must be non-negative'
    );
    this.dirty = true;
    this.clearTimer();
    this.timer = this.timers.setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.delayMs);
  }

  flush(): void {
    this.clearTimer();
    assert.equals(
      this.timer,
      null,
      'draft save timer must be cleared before flush'
    );
    if (!this.dirty) return;
    this.dirty = false;
    this.onFlush();
  }

  cancel(): void {
    this.clearTimer();
    this.dirty = false;
    assert.ok(
      this.timer === null && !this.dirty,
      'draft save debounce must be idle after cancel'
    );
  }

  private clearTimer(): void {
    if (this.timer === null) return;
    this.timers.clearTimeout(this.timer);
    this.timer = null;
    assert.equals(this.timer, null, 'draft save timer must be cleared');
  }
}

function mergeEvents(
  kept: readonly DebugEvent[],
  fresh: readonly DebugEvent[]
): readonly DebugEvent[] {
  const first = fresh[0]?.at;
  const before = first ? kept.filter((event) => event.at < first) : kept;
  return [...before, ...fresh].slice(-MAX_KEPT_EVENTS);
}

export function untilLimitStartsAgain(nowMs: number): number {
  const DAY_MS = 24 * 60 * 60_000;
  const HOUR_MS = 60 * 60_000;
  const sinceMidnight = nowMs % DAY_MS;
  return sinceMidnight < HOUR_MS ? HOUR_MS : DAY_MS - sinceMidnight;
}

export async function flushWaitingReports(args: {
  readonly options: BugReportControllerOptions;
  readonly isDisposed: () => boolean;
  readonly currentRetryMs: number;
  readonly baseRetryMs: number;
  readonly maxRetryMs: number;
}): Promise<{
  readonly held: 'later' | 'limit' | null;
  readonly nextRetryMs: number;
  readonly waiting: number;
}> {
  const { options, isDisposed, currentRetryMs, baseRetryMs, maxRetryMs } = args;
  const { storage, connection, send, clock } = options;
  let nextRetryMs = baseRetryMs;
  let held: 'later' | 'limit' | null = null;
  for (const id of await storage.waitingIds()) {
    if (isDisposed() || !connection.online()) break;
    let outcome: SendOutcome;
    try {
      const kept = await storage.readWaiting(id);
      outcome = kept ? await send(kept.submission, kept.files) : 'failed';
    } catch {
      outcome = 'later';
    }
    if (outcome === 'limit') {
      held = outcome;
      nextRetryMs = untilLimitStartsAgain(clock.now());
      break;
    }
    if (outcome === 'later') {
      held = outcome;
      nextRetryMs = Math.min(currentRetryMs * 2, maxRetryMs);
      continue;
    }
    await storage.dropWaiting(id);
  }
  return {
    held,
    nextRetryMs,
    waiting: (await storage.waitingIds()).length,
  };
}

async function buildDraftPayload(
  options: BugReportControllerOptions,
  draft: Draft,
  detailsDeadlineMs: number
): Promise<KeptBugReport> {
  const { storage, clock, timers, providers, debug } = options;
  const pictures = await readMediaBatch(draft.screenshots, (screenshot) =>
    storage.readPicture(screenshot)
  );
  const attachments = await readMediaBatch(draft.attachments, (attachment) =>
    storage.readAttachment(attachment)
  );
  const annotations =
    draft.annotations && draft.annotations.length > 0
      ? draft.annotations
      : undefined;
  return {
    submission: {
      schema: 'bug-report/v1',
      id: draft.reportId,
      reporterId: await storage.reporterId(),
      description: draft.description.trim(),
      createdAt: new Date(clock.now()).toISOString(),
      debugInfo: {
        events: mergeEvents(draft.events, debug.snapshot()),
        details: await collectDiagnostics(
          providers(),
          timers,
          detailsDeadlineMs
        ),
      },
      ...(draft.subject ? { subject: draft.subject } : {}),
      ...(draft.category ? { category: draft.category } : {}),
      ...(annotations ? { annotations } : {}),
    },
    files: { pictures, attachments },
  };
}

type SendAttempt = {
  readonly outcome: SendOutcome | 'offline';
  readonly keptAs: string | null;
};

export function openDraftPatch(
  draft: Draft,
  screenshots: BugReportState['screenshots'],
  picking = false
): Partial<BugReportState> {
  return {
    open: true,
    picking,
    annotatingId: null,
    phase: 'draft',
    notice: null,
    description: draft.description,
    category: draft.category ?? null,
    annotations: draft.annotations ?? [],
    screenshots,
    attachments: draftAttachmentViews(draft),
  };
}

export function resetFreshDraft(
  draft: Draft,
  debug: DebugBuffer,
  subject?: BugReportSubject
): readonly string[] {
  const stale = draft.screenshots.map(({ id }) => id);
  draft.screenshots = [];
  delete draft.descriptionEdited;
  draft.events = debug.snapshot();
  if (subject) draft.subject = subject;
  else delete draft.subject;
  return stale;
}

export const CLEARED_DRAFT_STATE: Partial<BugReportState> = {
  picking: false,
  annotatingId: null,
  description: '',
  category: null,
  annotations: [],
  screenshots: [],
  attachments: [],
};

async function attemptSendReport(args: {
  readonly options: BugReportControllerOptions;
  readonly report: KeptBugReport;
  readonly waiting: () => number;
  readonly held: () => 'later' | 'limit' | null;
  readonly flush: () => Promise<void>;
}): Promise<SendAttempt> {
  if (!args.options.connection.online())
    return { outcome: 'offline', keptAs: null };
  if (args.waiting() > 0) await args.flush();
  if (args.waiting() > 0 && args.held() === 'limit')
    return { outcome: 'limit', keptAs: null };
  const keptAs = await args.options.storage.keep(args.report).catch(() => null);
  if (keptAs === null) return { outcome: 'failed', keptAs };
  return {
    outcome: await args.options.send(args.report.submission, args.report.files),
    keptAs,
  };
}

async function settleSendAttempt(args: {
  readonly storage: BugReportStorage;
  readonly draft: Draft;
  readonly report: KeptBugReport;
  readonly attempt: SendAttempt;
}): Promise<
  | { readonly cleared: false; readonly waiting: number }
  | {
      readonly cleared: true;
      readonly nextDraft: Draft;
      readonly waiting: number;
    }
> {
  const { storage, draft, report, attempt } = args;
  const { outcome, keptAs } = attempt;
  const delivered = outcome === 'sent' || outcome === 'failed';
  if (delivered && keptAs !== null) await storage.dropWaiting(keptAs);
  if (outcome === 'failed') {
    return { cleared: false, waiting: (await storage.waitingIds()).length };
  }
  if (!delivered && keptAs === null) {
    try {
      await storage.keep(report);
    } catch {
      return { cleared: false, waiting: (await storage.waitingIds()).length };
    }
  }
  const nextDraft = await storage.clearDraft(draft);
  return {
    cleared: true,
    nextDraft,
    waiting: (await storage.waitingIds()).length,
  };
}

export type DeliverDraftResult =
  | { readonly ok: false; readonly waiting?: number }
  | {
      readonly ok: true;
      readonly nextDraft: Draft;
      readonly outcome: SendOutcome | 'offline';
      readonly waiting: number;
    };

export async function deliverDraftReport(args: {
  readonly options: BugReportControllerOptions;
  readonly draft: Draft;
  readonly detailsDeadlineMs: number;
  readonly enqueue: <T>(work: () => Promise<T>) => Promise<T | undefined>;
  readonly waiting: () => number;
  readonly held: () => 'later' | 'limit' | null;
  readonly flush: () => Promise<void>;
}): Promise<DeliverDraftResult> {
  const ready = await args.enqueue(() =>
    buildDraftPayload(args.options, args.draft, args.detailsDeadlineMs)
  );
  if (!ready) return { ok: false };
  const attempt = await attemptSendReport({
    options: args.options,
    report: ready,
    waiting: args.waiting,
    held: args.held,
    flush: args.flush,
  });
  const settled = await args.enqueue(() =>
    settleSendAttempt({
      storage: args.options.storage,
      draft: args.draft,
      report: ready,
      attempt,
    })
  );
  if (!settled) return { ok: false };
  if (!settled.cleared) return { ok: false, waiting: settled.waiting };
  return {
    ok: true,
    nextDraft: settled.nextDraft,
    outcome: attempt.outcome,
    waiting: settled.waiting,
  };
}
