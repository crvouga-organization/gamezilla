// @io-wall-ok timers network

import type { HttpClient } from '@platform/http-client-shared/types';
import { createReportHost } from '@platform/ui-recovery-client/opening';
import type { BrowserBugReportsOptions, EarlyErrorRecord } from './wall-boot';

const BUG_REPORT_REQUEST_EVENT = 'bug-report:open';
const BUG_REPORT_PICK_EVENT = 'bug-report:pick';
const FEEDBACK_READY_EVENT = 'feedback:app-usable';
const FALLBACK_BOOT_MS = 60_000;

type EarlyBuffers = {
  readonly errors: EarlyErrorRecord[];
  readonly rejections: { readonly reason: unknown }[];
  readonly applicationErrors: unknown[];
  readonly requests: Event[];
};

type BootMount = { readonly dispose: () => void };

function afterUsableTurn(run: () => void): () => void {
  const handle = setTimeout(run, 0);
  return () => clearTimeout(handle);
}

type BootState = {
  readonly early: AbortController;
  disposed: boolean;
  mounted: BootMount | null;
};

function mountWallBoot(
  options: BrowserBugReportsOptions & { readonly http: HttpClient },
  host: HTMLElement,
  buffers: EarlyBuffers,
  state: BootState
): void {
  void import('./wall-boot').then(({ mountBrowserBugReports }) => {
    if (state.disposed) return;
    state.early.abort();
    state.mounted = mountBrowserBugReports(options, host, {
      errors: buffers.errors.splice(0),
      rejections: buffers.rejections.splice(0),
      applicationErrors: buffers.applicationErrors.splice(0),
      requests: buffers.requests.splice(0),
    });
  });
}

function createBootTrigger(
  options: BrowserBugReportsOptions & { readonly http: HttpClient },
  host: HTMLElement,
  buffers: EarlyBuffers,
  early: AbortController
): {
  readonly loadNow: () => void;
  readonly loadAfterPaint: () => void;
  readonly dispose: () => void;
} {
  const state: BootState = {
    early,
    disposed: false,
    mounted: null,
  };
  let started = false;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = setTimeout(
    () => loadNow(),
    FALLBACK_BOOT_MS
  );
  let cancelPaint: (() => void) | null = null;
  const clearFallback = (): void => {
    if (fallbackTimer === null) return;
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  };
  const clearPaint = (): void => {
    cancelPaint?.();
    cancelPaint = null;
  };
  const loadNow = (): void => {
    if (started || state.disposed) return;
    started = true;
    clearFallback();
    clearPaint();
    mountWallBoot(options, host, buffers, state);
  };
  const loadAfterPaint = (): void => {
    if (started || state.disposed || cancelPaint !== null) return;
    cancelPaint = afterUsableTurn(loadNow);
  };
  return {
    loadNow,
    loadAfterPaint,
    dispose: () => {
      state.disposed = true;
      early.abort();
      clearFallback();
      clearPaint();
      state.mounted?.dispose();
      state.mounted = null;
      host.remove();
    },
  };
}

function listenForEarlyRequestEvents(
  doc: EventTarget,
  buffers: EarlyBuffers,
  signal: AbortSignal,
  loadNow: () => void
): void {
  const queueRequest = (event: Event): void => {
    buffers.requests.push(event);
    loadNow();
  };
  doc.addEventListener(BUG_REPORT_REQUEST_EVENT, queueRequest, { signal });
  doc.addEventListener(BUG_REPORT_PICK_EVENT, queueRequest, { signal });
}

function listenForEarlyErrors(
  win: EventTarget,
  buffers: EarlyBuffers,
  signal: AbortSignal,
  loadNow: () => void
): void {
  win.addEventListener(
    'error',
    (event: Event) => {
      if (event instanceof ErrorEvent) {
        buffers.errors.push({
          message: event.message,
          filename: event.filename,
          lineno: event.lineno,
          colno: event.colno,
          error: event.error,
        });
      }
      loadNow();
    },
    { signal }
  );
  win.addEventListener(
    'unhandledrejection',
    (event: Event) => {
      const reason: unknown =
        'reason' in event ? Reflect.get(event, 'reason') : undefined;
      buffers.rejections.push({ reason });
      loadNow();
    },
    { signal }
  );
}

function listenForApplicationErrors(args: {
  readonly doc: EventTarget;
  readonly eventName: string;
  readonly buffers: EarlyBuffers;
  readonly signal: AbortSignal;
  readonly loadNow: () => void;
}): void {
  args.doc.addEventListener(
    args.eventName,
    (event: Event) => {
      const detail: unknown =
        event instanceof CustomEvent ? event.detail : undefined;
      args.buffers.applicationErrors.push(detail);
      args.loadNow();
    },
    { signal: args.signal }
  );
}

function attachEarlyListeners(args: {
  readonly win: EventTarget;
  readonly doc: EventTarget;
  readonly applicationErrorEvent?: string;
  readonly buffers: EarlyBuffers;
  readonly signal: AbortSignal;
  readonly loadNow: () => void;
  readonly loadAfterPaint: () => void;
}): void {
  const { win, doc, buffers, signal, loadNow, loadAfterPaint } = args;
  listenForEarlyErrors(win, buffers, signal, loadNow);
  win.addEventListener('contextmenu', loadNow, { once: true, signal });
  doc.addEventListener(FEEDBACK_READY_EVENT, loadAfterPaint, {
    once: true,
    signal,
  });
  if (args.applicationErrorEvent !== undefined) {
    listenForApplicationErrors({
      doc,
      eventName: args.applicationErrorEvent,
      buffers,
      signal,
      loadNow,
    });
  }
  listenForEarlyRequestEvents(doc, buffers, signal, loadNow);
}

export function bootBrowserBugReports(
  options: BrowserBugReportsOptions
): () => void {
  const host = createReportHost(document);
  const http: HttpClient = options.http ?? {
    fetch: (input, init) => fetch(input, init),
  };
  const buffers: EarlyBuffers = {
    errors: [],
    rejections: [],
    applicationErrors: [],
    requests: [],
  };
  const early = new AbortController();
  const trigger = createBootTrigger({ ...options, http }, host, buffers, early);
  attachEarlyListeners({
    win: window,
    doc: document,
    ...(options.applicationErrorEvent !== undefined
      ? { applicationErrorEvent: options.applicationErrorEvent }
      : {}),
    buffers,
    signal: early.signal,
    loadNow: trigger.loadNow,
    loadAfterPaint: trigger.loadAfterPaint,
  });

  const failed = (error: unknown): void => {
    window.dispatchEvent(new ErrorEvent('error', { error }));
  };
  try {
    void options.startApplication().catch(failed);
  } catch (error) {
    failed(error);
  }
  return trigger.dispose;
}
