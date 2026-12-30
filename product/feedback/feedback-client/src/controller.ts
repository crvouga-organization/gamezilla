import { assert } from '@platform/assert-shared/singleton';
import {
  isDescribed,
  MAX_DESCRIPTION_LENGTH,
} from '@product/feedback-shared/bug-report';
import type { ScreenshotFile } from '@product/feedback-shared/screenshots';
import {
  MAX_SCREENSHOTS,
  pictureType,
} from '@product/feedback-shared/screenshots';
import type {
  BugReportAnnotation,
  BugReportSubject,
  FeedbackCategory,
} from '@product/feedback-shared/types';
import * as support from './controller-support';
import type { BugReportNotice } from './copy';
import * as draftFiles from './draft-files';
import { RetrySchedule } from './retry-schedule';
import type { Draft } from './storage';

export type { BugReportState } from './controller-support';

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
  private freshPicker = false;
  private readonly retry: RetrySchedule;
  private retryMs = RETRY_MS;
  private held: 'later' | 'limit' | null = null;
  private disposed = false;
  readonly ready: Promise<void>;

  constructor(private readonly options: support.BugReportControllerOptions) {
    assert.defined(options.storage, 'bug report controller requires storage');
    assert.defined(options.timers, 'bug report controller requires timers');
    const onSave = () => this.queueDraftSave();
    this.retry = new RetrySchedule(options.timers, () => void this.flush());
    this.draftSave = new support.DraftSaveDebounce(
      options.timers,
      DRAFT_SAVE_DEBOUNCE_MS,
      onSave
    );
    this.ready = this.enqueue(() => this.load());
  }

  readonly state = (): support.BugReportState => this.current;

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private set(change: Partial<support.BugReportState>): void {
    assert.record(change, 'bug report state patch must be an object');
    const next = { ...this.current, ...change };
    const id = next.annotatingId;
    if (id !== null && !next.screenshots.find((shot) => shot.id === id)?.url)
      next.annotatingId = null;
    this.current = next;
    for (const listener of this.listeners) listener();
  }

  private enqueue<Result>(
    work: () => Promise<Result>
  ): Promise<Result | undefined> {
    assert.ok(typeof work === 'function', 'enqueued work must be function');
    const next = this.queue.then(work).catch(() => undefined);
    this.queue = next;
    return next;
  }

  private async load(): Promise<void> {
    const { storage } = this.options;
    assert.defined(storage, 'bug report load requires storage');
    this.draft = await storage.loadDraft();
    this.set({
      ...support.openDraftPatch(this.draft, await this.views()),
      open: this.current.open,
      waiting: (await storage.waitingIds()).length,
    });
    void this.flush();
  }

  private views(): Promise<support.BugReportState['screenshots']> {
    const { storage } = this.options;
    return draftFiles.loadScreenshotViews(this.draft, this.urls, storage);
  }

  private queueDraftSave(): void {
    if (this.saveQueued) return;
    assert.defined(this.options.storage, 'draft save requires storage');
    this.saveQueued = true;
    void this.enqueue(async () => {
      this.saveQueued = false;
      if (this.draft) await this.options.storage.saveDraft(this.draft);
    });
  }

  private abortAll(captureOnly = false): void {
    assert.defined(this.options.timers, 'abortAll requires timers');
    this.activeCapture?.abort();
    this.activeCapture = null;
    if (captureOnly) return;
    this.activeCompression?.abort();
    this.activeCompression = null;
  }

  private captureScreenshot(draft: Draft): Promise<ScreenshotFile | null> {
    assert.defined(draft, 'screenshot capture requires a draft');
    this.abortAll(true);
    const marks = draftFiles.marksForDraft(draft);
    const active = support.startScreenshotCapture({
      ...this.options,
      deadlineMs: SCREENSHOT_DEADLINE_MS,
      highlight: marks ? undefined : draft.subject?.box,
      marks,
    });
    this.activeCapture = active;
    return active.promise.finally(() => {
      if (this.activeCapture === active) this.activeCapture = null;
    });
  }

  private beginScreenshot(
    draft: Draft,
    target: draftFiles.ScreenshotTarget
  ): void {
    assert.defined(draft, 'beginScreenshot requires a draft');
    this.set({ capturing: true });
    const attached: Promise<void> = this.captureScreenshot(draft)
      .then((file) =>
        this.enqueue(async () => {
          if (this.disposed || this.draft !== draft) return;
          if (this.capturing !== attached) return;
          const patch = await draftFiles.storeCapturedScreenshot({
            ...this.options,
            urls: this.urls,
            draft,
            target,
            file,
          });
          if (patch) this.set(patch);
        })
      )
      .finally(() => {
        if (this.capturing !== attached) return;
        this.capturing = null;
        this.set({ capturing: false });
      });
    this.capturing = attached;
  }

  private cachedViews(draft: Draft, empty: boolean) {
    return empty ? [] : draftFiles.cachedScreenshotViews(draft, this.urls);
  }

  private prepareOpen(
    draft: Draft,
    subject?: BugReportSubject
  ): { readonly started: boolean; readonly stale: readonly string[] } {
    const started = support.hasStartedDraft(draft);
    const stale = started
      ? []
      : support.resetFreshDraft(draft, this.options.debug, subject);
    if (!started) this.beginScreenshot(draft, { kind: 'initial' });
    this.set(support.openDraftPatch(draft, this.cachedViews(draft, !started)));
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
          return;
        }
        const { started, stale } = this.prepareOpen(this.draft, subject);
        await this.finishOpen(this.draft, started, stale);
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
    this.freshPicker = fresh;
    if (fresh) support.resetFreshDraft(draft, this.options.debug);
    this.set(
      support.openDraftPatch(draft, this.cachedViews(draft, fresh), true)
    );
  };

  readonly commitAnnotations = (
    annotations: readonly BugReportAnnotation[]
  ): void => {
    const draft = this.draft;
    if (!draft || this.current.phase !== 'draft') return;
    const target = draftFiles.applyDraftAnnotations(
      draft,
      annotations,
      (this.current.picking && this.freshPicker) || this.current.capturing
    );
    this.set({
      open: true,
      picking: false,
      annotations: draft.annotations ?? [],
      description: draft.description,
      notice: null,
    });
    this.draftSave.schedule();
    if (target) this.beginScreenshot(draft, target);
  };

  readonly removeAnnotation = (index: number): void => {
    const next = this.current.annotations.filter((pin) => pin.index !== index);
    if (next.length === this.current.annotations.length) return;
    this.commitAnnotations(next.map((pin, i) => ({ ...pin, index: i + 1 })));
  };

  readonly captureAnotherScreenshot = (): void => {
    const draft = this.draft;
    if (!draft || this.current.phase !== 'draft') return;
    if (draft.screenshots.length >= MAX_SCREENSHOTS) {
      this.refuse('too-many');
      return;
    }
    this.set({ notice: null });
    this.beginScreenshot(draft, { kind: 'snap' });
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
    if (this.current.notice === 'screenshot-refresh-failed')
      this.cancelAnnotating();
    else this.set({ annotatingId: null, notice: null });
    return this.enqueue(async () => {
      if (this.draft !== draft) return;
      await draftFiles.replaceDraftPicture({
        ...this.options,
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
    this.draft.descriptionEdited = true;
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
    assert.defined(draft, 'addFile requires a draft');
    assert.defined(file, 'addFile requires a file');
    const compression = new AbortController();
    this.activeCompression = compression;
    let outcome: Awaited<ReturnType<typeof draftFiles.addToDraft>>;
    try {
      outcome = await draftFiles.addToDraft(
        {
          ...this.options,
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
    const attachments = draftFiles.draftAttachmentViews(draft);
    this.set(
      kind === 'screenshot'
        ? { screenshots, notice: null }
        : { attachments, notice: null }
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
    assert.defined(draft, 'deliver requires a draft');
    await this.capturing;
    if (this.current.notice === 'screenshot-refresh-failed') {
      this.set({ phase: 'draft' });
      return;
    }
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
      const wait =
        result.waiting === undefined ? {} : { waiting: result.waiting };
      this.set({ phase: 'draft', notice: 'failed', ...wait });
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
    if (!this.disposed && this.current.waiting > 0)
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
      .then((r) => {
        this.held = r.held;
        this.retryMs = r.nextRetryMs;
        this.set({ waiting: r.waiting });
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
    await Promise.all([
      this.queue,
      this.sending,
      this.capturing,
      this.flushing,
    ]);
    await this.queue;
  }

  dispose(): void {
    this.disposed = true;
    this.draftSave.cancel();
    this.abortAll();
    this.retry.cancel();
    this.listeners.clear();
    assert.equals(this.listeners.size, 0, 'listeners must be cleared');
  }
}
