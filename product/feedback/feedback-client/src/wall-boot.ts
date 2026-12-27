// @io-wall-ok random platform

import { webCacheStorage } from '@platform/browser-client/web-cache-storage';
import { wallClock, wallTimers } from '@platform/clock-shared/wall';
import type { HttpClient } from '@platform/http-client-shared/types';
import { createCacheApiObjectStore } from '@platform/object-store-opfs-shared/impl-cache-api';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { captureEvidence } from '@product/ui-shell-client/evidence';
import { browserDetails, detectPlatform } from './browser-details';
import { feedbackMedia } from './feedback-media';
import { mountBugReports } from './mount-bug-reports';
import type { ConnectionPort } from './ports';
import {
  BUG_REPORT_PICK_EVENT,
  BUG_REPORT_REQUEST_EVENT,
} from './request-bug-report';
import { browserPort } from './wall-browser';

const PREPARE_AFTER_MS = 8000;
const browserConnection: ConnectionPort = {
  online: () => navigator.onLine,
  subscribe(listener) {
    addEventListener('online', listener);
    addEventListener('offline', listener);
    return () => {
      removeEventListener('online', listener);
      removeEventListener('offline', listener);
    };
  },
};

export type BrowserBugReportsOptions = {
  readonly endpoint: string;
  readonly build?: string;
  readonly automaticCrashes?: boolean;
  readonly startApplication: () => Promise<unknown>;
  readonly applicationErrorEvent?: string;
  readonly http?: HttpClient;
};

export type EarlyErrorRecord = {
  readonly message: string;
  readonly filename: string;
  readonly lineno: number;
  readonly colno: number;
  readonly error: unknown;
};

export type EarlyBugReportEvents = {
  readonly errors: readonly EarlyErrorRecord[];
  readonly rejections: readonly { readonly reason: unknown }[];
  readonly applicationErrors?: readonly unknown[];
  readonly requests: readonly Event[];
};

function replayRequestEvent(event: Event): void {
  if (event.type === BUG_REPORT_PICK_EVENT) {
    document.dispatchEvent(new CustomEvent(BUG_REPORT_PICK_EVENT));
    return;
  }
  const detail: unknown =
    event instanceof CustomEvent ? event.detail : undefined;
  document.dispatchEvent(new CustomEvent(BUG_REPORT_REQUEST_EVENT, { detail }));
}

function replayEarlyBugReportEvents(
  early: EarlyBugReportEvents,
  applicationErrorEvent?: string
): void {
  for (const record of early.errors) {
    window.dispatchEvent(
      new ErrorEvent('error', {
        message: record.message,
        filename: record.filename,
        lineno: record.lineno,
        colno: record.colno,
        error:
          record.error instanceof Error
            ? record.error
            : new Error(record.message),
      })
    );
  }
  for (const record of early.rejections) {
    window.dispatchEvent(
      new ErrorEvent('error', {
        error:
          record.reason instanceof Error
            ? record.reason
            : new Error(String(record.reason)),
        message: String(record.reason),
      })
    );
  }
  if (applicationErrorEvent !== undefined) {
    for (const detail of early.applicationErrors ?? []) {
      document.dispatchEvent(
        new CustomEvent(applicationErrorEvent, { detail })
      );
    }
  }
  for (const event of early.requests) replayRequestEvent(event);
}

function createBrowserStore() {
  const caches = webCacheStorage();
  return caches === null
    ? new ObjectStoreImplInMemory()
    : createCacheApiObjectStore({ baseDir: 'bug-reports', caches });
}

export function mountBrowserBugReports(
  options: BrowserBugReportsOptions & { readonly http: HttpClient },
  host: HTMLElement,
  early: EarlyBugReportEvents
) {
  const { screenshot, normalizeImage, compressVideo } = captureEvidence(
    document,
    feedbackMedia
  );
  const bugReports = mountBugReports({
    window,
    document,
    host,
    endpoint: options.endpoint,
    http: options.http,
    store: createBrowserStore(),
    clock: wallClock,
    timers: wallTimers,
    createId: () => crypto.randomUUID(),
    screenshot,
    normalizeImage,
    compressVideo,
    connection: browserConnection,
    ...(options.automaticCrashes
      ? {
          automaticCrashes: {
            build: options.build ?? 'unknown',
            platform: detectPlatform(window),
          },
        }
      : {}),
    providers: browserDetails(window, options.build ?? 'unknown'),
    browser: browserPort(window),
    loadSurface: () => import('./bug-report-surface-wall'),
    ...(options.applicationErrorEvent
      ? { applicationErrorEvent: options.applicationErrorEvent }
      : {}),
  });
  const prepareTimer = wallTimers.setTimeout(() => {
    screenshot.prepare();
    bugReports.prepareSurface();
  }, PREPARE_AFTER_MS);
  replayEarlyBugReportEvents(early, options.applicationErrorEvent);
  return {
    ...bugReports,
    dispose(): void {
      wallTimers.clearTimeout(prepareTimer);
      bugReports.dispose();
    },
  };
}
