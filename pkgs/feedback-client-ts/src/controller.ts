import {
  isDescribed,
  MAX_DESCRIPTION_LENGTH,
  MAX_SCREENSHOTS,
  pictureType,
} from '@pkgs/feedback-shared-ts/bug-report';
import type {
  BugReportAnnotation,
  BugReportSubject,
  FeedbackCategory,
  ScreenshotFile,
} from '@pkgs/feedback-shared-ts/types';
import * as support from './controller-support';
import type { BugReportNotice } from './copy';
import * as draftFiles from './draft-files';
import { RetrySchedule } from './retry-schedule';
import type { Draft } from './storage';

export type {
  BugReportControllerOptions,
  BugReportPhase,
  BugReportState,
} from './controller-support';

export const SCREENSHOT_DEADLINE_MS = 2500;
export const DRAFT_SAVE_DEBOUNCE_MS = 250;
const DETAILS_DEADLINE_MS = 1500;
export const RETRY_MS = 60_000;
export const MAX_RETRY_MS = 30 * 60_000;

export class BugReportController {
  private current = support.INITIAL_BUG_REPORT_STATE;
  private draft: Draft | null = null;
  private readonly urls = new Map<string, string | null>();
  private readonly listeners = new Set<() => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private sending: Promise<void> | null = null;
  private capturing: Promise<void> | null = null;
  private activeCapture: support.ActiveScreenshotCapture | null = null;
  private activeCompression: AbortController | null = null;
  private flushing: Promise<void> | null = null;
  private saveQueued = false;
  private readonly draftSave: support.DraftSaveDebounce;
  private pendingOpen = false;
  private readonly retry: RetrySchedule;
  private retryMs = RETRY_MS;
  private held: 'later' | 'limit' | null = null;
  private disposed = false;
  readonly ready: Promise<void>;

  constructor(private readonly options: support.BugReportControllerOptions) {
    this.retry = new RetrySchedule(options.timers, () => void this.flush());
    this.draftSave = new support.DraftSaveDebounce(
      options.timers,
      DRAFT_SAVE_DEBOUNCE_MS,
      () => this.queueDraftSave()
    );
    this.ready = this.enqueue(() => this.load());
  }

  readonly state = (): support.BugReportState => this.current;

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private set(change: Partial<support.BugReportState>): void {
    this.current = { ...this.current, ...change };
    for (const listener of this.listeners) listener();
  }

  private enqueue<Result>(
    work: () => Promise<Result>
  ): Promise<Result | undefined> {
    const next = this.queue.then(work).catch(() => undefined);
    this.queue = next;
    return next;
  }

  private async load(): Promise<void> {
    const { storage } = this.options;
    this.draft = await storage.loadDraft();
    this.set({
      ...support.openDraftPatch(
        this.draft,
        await this.views(),
        draftFiles.draftAttachmentViews(this.draft)
      ),
      open: this.current.open,
      waiting: (await storage.waitingIds()).length,
    });
    void this.flush();
  }

  private views(): Promise<support.BugReportState['screenshots']> {
    return draftFiles.loadScreenshotViews(
      this.draft,
      this.urls,
      this.options.storage
    );
  }

  private queueDraftSave(): void {
    if (this.saveQueued) return;
    this.saveQueued = true;
    void this.enqueue(async () => {
      this.saveQueued = false;
      if (this.draft) await this.options.storage.saveDraft(this.draft);
    });
  }

  private abortAll(captureOnly = false): void {
    this.activeCapture?.abort();
    this.activeCapture = null;
    if (captureOnly) return;
    this.activeCompression?.abort();
    this.activeCompression = null;
  }

  private captureScreenshot(draft: Draft): Promise<ScreenshotFile | null> {
    this.abortAll(true);
    const marks = draftFiles.marksForDraft(draft);
    const active = support.startScreenshotCapture({
      screenshot: this.options.screenshot,
      timers: this.options.timers,
      deadlineMs: SCREENSHOT_DEADLINE_MS,
      highlight: marks ? undefined : draft.subject?.box,
      marks,
    });
    this.activeCapture = active;
    return active.promise.finally(() => {
      if (this.activeCapture === active) this.activeCapture = null;
    });
  }

  private async attachScreenshot(
    draft: Draft,
    file: ScreenshotFile | null,
    replaceAuto = false
  ): Promise<void> {
    const contentType = file ? pictureType(file.bytes) : null;
    if (!file || contentType === null || this.draft !== draft) return;
    const saved = await draftFiles.storeCapturedScreenshot({
      storage: this.options.storage,
      urls: this.urls,
      draft,
      id: this.options.createId(),
      file: { contentType, bytes: file.bytes },
      replaceAuto,
    });
    if (saved) this.set({ screenshots: await this.views() });
  }

  private beginScreenshot(draft: Draft, replaceAuto = false): void {
    const taking = this.captureScreenshot(draft);
    this.set({ adding: this.current.adding + 1 });
    const attached = taking
      .then((file) =>
        this.enqueue(() => this.attachScreenshot(draft, file, replaceAuto))
      )
      .finally(() => {
        this.set({ adding: this.current.adding - 1 });
        if (this.capturing === attached) this.capturing = null;
      });
    this.capturing = attached;
  }

  private prepareOpen(
    draft: Draft,
    subject?: BugReportSubject
  ): { readonly started: boolean; readonly stale: readonly string[] } {
    const started = support.hasStartedDraft(draft);
    const stale = started
      ? []
      : support.resetFreshDraft(draft, this.options.debug, subject);
    if (!started) this.beginScreenshot(draft);
    this.set(
      support.openDraftPatch(
        draft,
        started ? draftFiles.cachedScreenshotViews(draft, this.urls) : [],
        draftFiles.draftAttachmentViews(draft)
      )
    );
    return { started, stale };
  }

  readonly open = (subject?: BugReportSubject): Promise<void> => {
    if (this.current.open || this.disposed) return Promise.resolve();
    if (this.current.phase === 'sending') {
      this.set({ open: true });
      return Promise.resolve();
    }
    const draft = this.draft;
    if (!draft) {
      this.pendingOpen = true;
      this.set({ open: true });
      return this.enqueue(async () => {
        if (!this.pendingOpen) return;
        this.pendingOpen = false;
        if (!this.draft || this.disposed) return;
        if (this.current.phase === 'sending') {
          this.set({ open: true });
        } else {
          const { started, stale } = this.prepareOpen(this.draft, subject);
          await this.finishOpen(this.draft, started, stale);
        }
      });
    }
    const { started, stale } = this.prepareOpen(draft, subject);
    return this.enqueue(() => this.finishOpen(draft, started, stale));
  };

  private async finishOpen(
    draft: Draft,
    started: boolean,
    stale: readonly string[]
  ): Promise<void> {
    if (this.draft !== draft || this.disposed) return;
    if (started) {
      const views = await this.views();
      if (this.draft === draft && this.current.open)
        this.set({ screenshots: views });
    }
    for (const id of stale) await this.options.storage.deletePicture(id);
    await this.options.storage.saveDraft(draft);
  }

  readonly close = (): void => {
    this.pendingOpen = false;
    this.draftSave.flush();
    const { open, picking, annotatingId } = this.current;
    if (open || picking || annotatingId !== null)
      this.set({ open: false, picking: false, annotatingId: null });
  };

  readonly cancelPicking = (): void => {
    if (this.current.picking) this.set({ picking: false });
  };
  readonly cancelAnnotating = (): void => {
    if (this.current.annotatingId !== null) this.set({ annotatingId: null });
  };
  readonly selectCategory = (category: FeedbackCategory | null): void => {
    if (!this.draft || this.current.phase !== 'draft') return;
    this.draft.category = category;
    this.set({ category });
    this.draftSave.schedule();
  };

  readonly startPicking = (): void => {
    if (this.disposed || this.current.phase === 'sending') return;
    const draft = this.draft;
    if (!draft) {
      void this.open().then(() => {
        if (!this.disposed) this.set({ picking: true, phase: 'draft' });
      });
      return;
    }
    const fresh = !support.hasStartedDraft(draft) && !this.current.open;
    if (fresh) support.resetFreshDraft(draft, this.options.debug);
    this.set(
      support.openDraftPatch(
        draft,
        fresh ? [] : draftFiles.cachedScreenshotViews(draft, this.urls),
        draftFiles.draftAttachmentViews(draft),
        true
      )
    );
  };

  readonly commitAnnotations = (
    annotations: readonly BugReportAnnotation[]
  ): void => {
    const draft = this.draft;
    if (!draft || this.current.phase !== 'draft') return;
    draftFiles.applyDraftAnnotations(
      draft,
      annotations,
      MAX_DESCRIPTION_LENGTH
    );
    this.set({
      open: true,
      picking: false,
      annotations: draft.annotations ?? [],
      description: draft.description,
      notice: null,
    });
    this.draftSave.schedule();
    if (annotations.length > 0 || draft.screenshots.length === 0)
      this.beginScreenshot(draft, true);
  };

  readonly removeAnnotation = (index: number): void => {
    const draft = this.draft;
    if (!draft || this.current.phase !== 'draft') return;
    this.set({ annotations: draftFiles.removeDraftAnnotation(draft, index) });
    this.draftSave.schedule();
  };

  readonly captureAnotherScreenshot = (): void => {
    const draft = this.draft;
    if (!draft || this.current.phase !== 'draft') return;
    if (draft.screenshots.length >= MAX_SCREENSHOTS) {
      this.refuse('too-many');
    } else {
      this.set({ notice: null });
      this.beginScreenshot(draft, false);
    }
  };

  readonly startAnnotating = (id: string): void => {
    const has = this.current.screenshots.some((s) => s.id === id);
    if (this.current.phase === 'draft' && has) this.set({ annotatingId: id });
  };

  readonly saveAnnotatedScreenshot = (
    id: string,
    file: ScreenshotFile
  ): Promise<void> => {
    const draft = this.draft;
    const contentType = pictureType(file.bytes);
    if (!draft || this.current.phase !== 'draft' || contentType === null)
      return Promise.resolve();
    this.set({ annotatingId: null, notice: null });
    return this.enqueue(async () => {
      if (this.draft !== draft) return;
      await draftFiles.replaceDraftPicture({
        storage: this.options.storage,
        urls: this.urls,
        draft,
        id,
        nextId: this.options.createId(),
        file: { contentType, bytes: file.bytes },
      });
      this.set({ screenshots: await this.views() });
    }).then(() => undefined);
  };

  readonly describe = (description: string): void => {
    if (!this.draft || this.current.phase !== 'draft') return;
    this.draft.description = description.slice(0, MAX_DESCRIPTION_LENGTH);
    this.set({
      description: this.draft.description,
      notice: this.current.notice === 'describe' ? null : this.current.notice,
    });
    this.draftSave.schedule();
  };

  readonly discard = (): Promise<void> => {
    const draft = this.draft;
    if (!draft || this.current.phase !== 'draft') return Promise.resolve();
    this.draftSave.cancel();
    this.abortAll();
    return this.enqueue(async () => {
      this.draft = await this.options.storage.clearDraft(draft);
      this.urls.clear();
      this.set({ open: false, ...support.CLEARED_DRAFT_STATE, notice: null });
    });
  };

  readonly addFiles = (
    files: readonly draftFiles.ChosenFile[]
  ): Promise<void> => {
    const draft = this.draft;
    if (!draft || this.current.phase !== 'draft' || files.length === 0)
      return Promise.resolve();
    this.set({ adding: this.current.adding + files.length, notice: null });
    return this.enqueue(async () => {
      for (const file of files) {
        try {
          if (this.draft === draft) await this.addFile(draft, file);
        } catch {
          this.refuse('failed');
        } finally {
          this.set({ adding: this.current.adding - 1 });
        }
      }
    });
  };

  private refuse(notice: BugReportNotice): void {
    if (this.current.notice === null) this.set({ notice });
  }

  private async addFile(
    draft: Draft,
    file: draftFiles.ChosenFile
  ): Promise<void> {
    const compression = new AbortController();
    this.activeCompression = compression;
    let outcome: Awaited<ReturnType<typeof draftFiles.addToDraft>>;
    try {
      const { storage, createId, normalizeImage, compressVideo } = this.options;
      outcome = await draftFiles.addToDraft(
        {
          storage,
          createId,
          normalizeImage,
          compressVideo,
          capturing: this.capturing !== null,
          signal: compression.signal,
          onCompressing: (active) => {
            if (!this.disposed) this.set({ compressing: active });
          },
        },
        draft,
        file
      );
    } finally {
      if (this.activeCompression === compression) this.activeCompression = null;
    }
    if ('cancelled' in outcome || this.draft !== draft || this.disposed) return;
    if ('refused' in outcome) this.refuse(outcome.refused);
    else
      this.set(
        outcome.added === 'screenshot'
          ? { screenshots: await this.views() }
          : { attachments: draftFiles.draftAttachmentViews(draft) }
      );
  }

  readonly removeScreenshot = (id: string): void =>
    this.removeMedia('screenshot', id);

  readonly removeAttachment = (id: string): void =>
    this.removeMedia('attachment', id);

  private removeMedia(kind: 'screenshot' | 'attachment', id: string): void {
    const draft = this.draft;
    if (!draft || this.current.phase !== 'draft') return;
    draftFiles.clearDraftMedia(draft, kind, id);
    const screenshots = this.current.screenshots.filter((s) => s.id !== id);
    this.set(
      kind === 'screenshot'
        ? { screenshots, notice: null }
        : { attachments: draftFiles.draftAttachmentViews(draft), notice: null }
    );
    void this.enqueue(async () => {
      const { storage } = this.options;
      await (kind === 'screenshot'
        ? storage.deletePicture(id)
        : storage.deleteAttachment(id));
      if (this.draft === draft) await storage.saveDraft(draft);
    });
  }

  readonly send = (): Promise<void> => {
    if (this.sending !== null) return this.sending;
    if (!this.draft || this.current.phase !== 'draft') return Promise.resolve();
    if (!isDescribed(this.draft.description)) {
      this.set({ notice: 'describe' });
      return Promise.resolve();
    }
    this.draftSave.flush();
    this.set({ phase: 'sending', notice: null });
    this.sending = this.deliver(this.draft).finally(() => {
      this.sending = null;
    });
    return this.sending;
  };

  private async deliver(draft: Draft): Promise<void> {
    await this.capturing;
    const result = await support.deliverDraftReport({
      options: this.options,
      draft,
      detailsDeadlineMs: DETAILS_DEADLINE_MS,
      enqueue: (work) => this.enqueue(work),
      waiting: () => this.current.waiting,
      held: () => this.held,
      flush: this.flush,
    });
    if (!result.ok) {
      const waiting = result.waiting;
      this.set({
        phase: 'draft',
        notice: 'failed',
        ...(waiting === undefined ? {} : { waiting }),
      });
      return;
    }
    this.draftSave.cancel();
    this.draft = result.nextDraft;
    this.urls.clear();
    this.set({
      phase: 'done',
      ...support.CLEARED_DRAFT_STATE,
      notice: result.outcome,
      waiting: result.waiting,
    });
    if (result.outcome === 'limit')
      this.retryMs = support.untilLimitStartsAgain(this.options.clock.now());
    this.retrySoon();
  }

  private retrySoon(): void {
    if (this.disposed || this.current.waiting === 0) return;
    this.retry.arm(this.retryMs);
  }

  readonly flush = (): Promise<void> => {
    this.flushing ??= support
      .flushWaitingReports({
        options: this.options,
        isDisposed: () => this.disposed,
        currentRetryMs: this.retryMs,
        baseRetryMs: RETRY_MS,
        maxRetryMs: MAX_RETRY_MS,
      })
      .then((result) => {
        this.held = result.held;
        this.retryMs = result.nextRetryMs;
        this.set({ waiting: result.waiting });
      })
      .catch(() => undefined)
      .finally(() => {
        this.flushing = null;
        this.retrySoon();
      });
    return this.flushing;
  };

  async settled(): Promise<void> {
    this.draftSave.flush();
    await this.queue;
    await this.sending;
    await this.capturing;
    await this.flushing;
    await this.queue;
  }

  dispose(): void {
    this.disposed = true;
    this.draftSave.cancel();
    this.abortAll();
    this.retry.cancel();
    this.listeners.clear();
  }
}
