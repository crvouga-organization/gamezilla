import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type { HttpClient } from '@platform/http-client-shared/types';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { feedbackContextProviders } from '@product/feedback-shared/context';
import { createDebugBuffer } from '@product/feedback-shared/debug-buffer';
import type {
  ImageNormalizationPort,
  ScreenshotPort,
  VideoCompressionPort,
} from '@product/feedback-shared/evidence';
import type {
  BrowserPort,
  DiagnosticProvider,
} from '@product/feedback-shared/types';
import {
  enableSubjectActions,
  type SubjectActions,
} from '@product/ui-shell-client/subject';
import { createCrashReporter } from './automatic-crashes';
import { activeScreens } from './browser-details';
import type { renderBugReportSurface } from './bug-report-surface';
import { BugReportController } from './controller';
import { installDebugRecording } from './debug-recording';
import type { ConnectionPort } from './ports';
import {
  BUG_REPORT_PICK_EVENT,
  BUG_REPORT_REQUEST_EVENT,
  registerBugReports,
  requestedSubject,
} from './request-bug-report';
import { createBugReportSender } from './sender';
import { BugReportStorage } from './storage';
import { installThreeFingerPress } from './three-finger-press';

type BugReportSurfaceModule = {
  readonly renderBugReportSurface: typeof renderBugReportSurface;
};

function startupPending(): unknown {
  const session = feedbackContextProviders().find(
    ({ name }) => name === 'session'
  );
  const facts = session?.collect(new AbortController().signal);
  return typeof facts === 'object' && facts !== null
    ? Reflect.get(facts, 'startupPending')
    : undefined;
}

export type MountBugReportsOptions = {
  readonly window: Window;
  readonly document: Document;
  readonly host: HTMLElement;
  readonly endpoint: string;
  readonly http: HttpClient;
  readonly store: ObjectStore;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly createId: () => string;
  readonly screenshot: ScreenshotPort;
  readonly normalizeImage?: ImageNormalizationPort | undefined;
  readonly compressVideo?: VideoCompressionPort | undefined;
  readonly connection: ConnectionPort;
  readonly providers: readonly DiagnosticProvider[];
  readonly applicationErrorEvent?: string;
  readonly automaticCrashes?: {
    readonly build: string;
    readonly platform: string;
  };
  readonly browser?: BrowserPort;
  readonly loadSurface?: () => Promise<BugReportSurfaceModule>;
};

function shortcut(open: () => void, pick: () => void): (event: Event) => void {
  return (event) => {
    if (!(event instanceof KeyboardEvent)) return;
    if (!(event.ctrlKey || event.metaKey) || !event.shiftKey) return;
    if (event.code === 'KeyB') {
      event.preventDefault();
      open();
    } else if (event.code === 'KeyE') {
      event.preventDefault();
      pick();
    }
  };
}

function listenForRequests(args: {
  readonly document: Document;
  readonly onRequest: (event: Event) => void;
  readonly onPick: () => void;
  readonly onShortcut: (event: Event) => void;
}): () => void {
  const { document, onRequest, onPick, onShortcut } = args;
  document.addEventListener(BUG_REPORT_REQUEST_EVENT, onRequest);
  document.addEventListener(BUG_REPORT_PICK_EVENT, onPick);
  document.addEventListener('keydown', onShortcut);
  return () => {
    document.removeEventListener(BUG_REPORT_REQUEST_EVENT, onRequest);
    document.removeEventListener(BUG_REPORT_PICK_EVENT, onPick);
    document.removeEventListener('keydown', onShortcut);
  };
}

function flushWhenOnlineOrVisible(
  window: Window,
  document: Document,
  connection: ConnectionPort,
  controller: BugReportController
): () => void {
  const tryFlush = (): void => {
    if (connection.online()) void controller.flush();
  };
  const unsub = connection.subscribe(tryFlush);
  const page = webPageLifecycle(document);
  const stopListening = [
    page.onVisibility((isHidden) => {
      if (!isHidden) tryFlush();
    }),
    page.onReturn(() => tryFlush()),
  ];
  window.addEventListener('focus', tryFlush);
  return () => {
    unsub();
    for (const stop of stopListening) stop();
    window.removeEventListener('focus', tryFlush);
  };
}

function createController(
  options: MountBugReportsOptions,
  storage: BugReportStorage,
  debug: ReturnType<typeof createDebugBuffer>
): BugReportController {
  return new BugReportController({
    storage,
    send: createBugReportSender(options),
    screenshot: options.screenshot,
    normalizeImage: options.normalizeImage,
    compressVideo: options.compressVideo,
    connection: options.connection,
    debug,
    providers: () => [...options.providers, ...feedbackContextProviders()],
    clock: options.clock,
    timers: options.timers,
    createId: options.createId,
  });
}

function createSurfaceLoader(
  loadSurface: () => Promise<BugReportSurfaceModule>
) {
  let loaded: BugReportSurfaceModule | null = null;
  let pending: Promise<BugReportSurfaceModule> | null = null;
  const load = (): Promise<BugReportSurfaceModule> => {
    pending ??= loadSurface().then(
      (module) => {
        loaded = module;
        return module;
      },
      (error: unknown) => {
        pending = null;
        throw error;
      }
    );
    return pending;
  };
  return { current: () => loaded, load };
}

function mountSurfaceWhenNeeded(args: {
  readonly options: MountBugReportsOptions;
  readonly controller: BugReportController;
  readonly subjectActions: SubjectActions | undefined;
}) {
  const { options, controller, subjectActions } = args;
  options.host.setAttribute('data-feedback-root', '');
  const loader = createSurfaceLoader(
    options.loadSurface ?? (() => import('./bug-report-surface'))
  );
  let disposed = false;
  let mounted = false;
  let mounting: Promise<void> = Promise.resolve();
  let unmountSurface: (() => void) | null = null;
  const renderNow = (module: BugReportSurfaceModule): void => {
    if (disposed || unmountSurface !== null) return;
    unmountSurface = module.renderBugReportSurface(options.host, controller, {
      ...options,
      subjectActions,
    });
  };
  const ensureMounted = (): void => {
    if (disposed || mounted) return;
    if (!controller.state().open && !subjectActions?.active()) return;
    mounted = true;
    const ready = loader.current();
    if (ready !== null) {
      renderNow(ready);
      return;
    }
    mounting = loader.load().then(renderNow, () => {
      mounted = false;
    });
  };
  const unsubscribeController = controller.subscribe(ensureMounted);
  const unsubscribeMenu = subjectActions?.subscribe(ensureMounted);
  ensureMounted();
  return {
    prepare: () => void loader.load().catch(() => undefined),
    settled: () => mounting,
    dispose: () => {
      disposed = true;
      unsubscribeController();
      unsubscribeMenu?.();
      unmountSurface?.();
      unmountSurface = null;
    },
  };
}

function installRuntime(args: {
  readonly options: MountBugReportsOptions;
  readonly storage: BugReportStorage;
  readonly debug: ReturnType<typeof createDebugBuffer>;
  readonly controller: BugReportController;
  readonly open: () => void;
}) {
  const { options, storage, debug, controller, open } = args;
  const { window, document, timers } = options;
  const onRequest = (event: Event): void =>
    void controller.open(requestedSubject(event));
  const subjectActions =
    options.browser &&
    enableSubjectActions({
      document,
      browser: options.browser,
      onReport: (subject) => void controller.open(subject),
    });
  const surface = mountSurfaceWhenNeeded({
    options,
    controller,
    subjectActions,
  });
  const onPick = (): void => controller.startPicking();
  const cleanups: readonly (() => void)[] = [
    listenForRequests({
      document,
      onRequest,
      onPick,
      onShortcut: shortcut(open, onPick),
    }),
    installThreeFingerPress({ target: document, timers, onPress: open }),
    installDebugRecording({
      window,
      document,
      debug,
      timers,
      ...(options.automaticCrashes
        ? {
            onCrash: createCrashReporter({
              ...options.automaticCrashes,
              screens: () => activeScreens(document),
              startupPending,
              storage,
              clock: options.clock,
              flush: controller.flush,
            }),
          }
        : {}),
      onKeep: () => void storage.keepTrail(() => debug.snapshot()),
      ...(options.applicationErrorEvent
        ? { applicationErrorEvent: options.applicationErrorEvent }
        : {}),
    }),
    flushWhenOnlineOrVisible(window, document, options.connection, controller),
    registerBugReports(document, { controller }),
    surface.dispose,
    () => subjectActions?.dispose(),
  ];
  return { cleanups, surface };
}

export function mountBugReports(options: MountBugReportsOptions) {
  const debug = createDebugBuffer({ clock: options.clock });
  const storage = new BugReportStorage(options.store, options.createId);
  const controller = createController(options, storage, debug);
  const open = (): void => void controller.open();
  const restored = storage.loadTrail().then(debug.restore, () => undefined);
  const { cleanups, surface } = installRuntime({
    options,
    storage,
    debug,
    controller,
    open,
  });
  return {
    controller,
    debug,
    ready: Promise.all([controller.ready, restored]).then(() => undefined),
    prepareSurface: surface.prepare,
    async settled(): Promise<void> {
      await controller.settled();
      await surface.settled();
    },
    dispose(): void {
      for (const cleanup of cleanups) cleanup();
      controller.dispose();
    },
  };
}
