// @io-wall-ok platform environment
import { wallClock, wallTimers } from '@platform/clock-shared/wall';
import { BunWebviewDriver } from '@platform/ui-testing-bun-webview-shared/bun-webview-driver';
import { browserCallDiagnostics } from './browser-call-diagnostics';
import { serveBrowserProcess } from './browser-process-server';
import { chromeDocumentLoad } from './chrome-document-load';
import { chromeDocumentVisibility } from './chrome-document-visibility';
import { watchChromeFrames } from './chrome-frame-watch';
import { unmeasuredLayout, watchChromeLayout } from './chrome-layout-watch';
import { chromeOffline } from './chrome-offline';
import { crashAwareView } from './chrome-renderer-crash';
import { chromeScreencast, createCdpQueue } from './chrome-screencast';
import { chromeExposedControl } from './document-region';
import { lookAfterPress } from './look-after-press';
import { isRecord } from './remote-browser-driver';
import {
  ONLY_REPORTED,
  PAGE_PROBLEMS_VARIABLE,
  reportedWatch,
} from './reported-watch';
import type { BrowserDeviceOptions } from './wall-io';

function requiredText(record: object, key: string): string {
  const value: unknown = Reflect.get(record, key);
  if (typeof value === 'string') return value;
  throw new Error(`Browser device option ${key} must be a string`);
}

function optionalText(record: object, key: string): string | undefined {
  return Reflect.get(record, key) === undefined
    ? undefined
    : requiredText(record, key);
}

function parseBrowserDeviceOptions(raw: unknown): BrowserDeviceOptions {
  if (!isRecord(raw))
    throw new Error('Browser device options must be an object');
  const dataStore: unknown = Reflect.get(raw, 'dataStore');
  if (!isRecord(dataStore))
    throw new Error('Browser device option dataStore must be an object');
  const actorId = optionalText(raw, 'actorId');
  return {
    initialUrl: requiredText(raw, 'initialUrl'),
    ...(actorId === undefined ? {} : { actorId }),
    dataStore: { directory: requiredText(dataStore, 'directory') },
  };
}

function serializeOpenerCdp(opener: ReturnType<typeof crashAwareView>) {
  const enqueueCdp = createCdpQueue();
  return {
    get url() {
      return opener.url;
    },
    get title() {
      return opener.title;
    },
    get loading() {
      return opener.loading;
    },
    navigate: opener.navigate,
    evaluate: opener.evaluate,
    click: opener.click,
    press: opener.press,
    screenshot: opener.screenshot,
    close: opener.close,
    cdp: <T = unknown>(method: string, params?: Record<string, unknown>) =>
      enqueueCdp(() => opener.cdp<T>(method, params)),
  };
}

function createChromeControls(
  view: Bun.WebView,
  serializedOpener: ReturnType<typeof serializeOpenerCdp>,
  diagnostics: ReturnType<typeof browserCallDiagnostics>,
  appOrigin: string
) {
  const runCdp = <T = unknown>(
    method: string,
    params?: Record<string, unknown>
  ) =>
    diagnostics.watch(`opener.cdp(${method})`, () =>
      serializedOpener.cdp<T>(method, params)
    );
  const activateView = async () => {
    await runCdp('Page.bringToFront', {});
  };
  return {
    screencast: chromeScreencast({
      addEventListener: view.addEventListener.bind(view),
      removeEventListener: view.removeEventListener.bind(view),
      dispatchEvent: view.dispatchEvent.bind(view),
      cdp: serializedOpener.cdp,
    }),
    setOffline: chromeOffline(runCdp, appOrigin),
    activateView,
    readExposedControl: chromeExposedControl((method, params) =>
      runCdp(method, params)
    ),
  };
}

async function judgedAsAsked<Watch extends Parameters<typeof reportedWatch>[0]>(
  watch: Promise<Watch>
): Promise<Watch> {
  return process.env[PAGE_PROBLEMS_VARIABLE] === ONLY_REPORTED
    ? reportedWatch(await watch, (problem) => console.error(problem))
    : watch;
}

function openLayout(
  view: Bun.WebView,
  opener: ReturnType<typeof serializeOpenerCdp>,
  chrome: boolean,
  initialUrl: string
) {
  if (!chrome)
    return unmeasuredLayout('WebKit does not report layout-shift entries', {
      mustMeasure: Boolean(process.env['CI']),
      report: (message) => console.error(message),
    });
  return judgedAsAsked(
    watchChromeLayout(
      {
        get url() {
          return view.url;
        },
        addEventListener: view.addEventListener.bind(view),
        evaluate: opener.evaluate,
        cdp: opener.cdp,
      },
      new URL(initialUrl).origin,
      wallTimers
    )
  );
}

function openFrames(
  view: Bun.WebView,
  opener: ReturnType<typeof serializeOpenerCdp>,
  initialUrl: string
) {
  return judgedAsAsked(
    watchChromeFrames(
      {
        get url() {
          return view.url;
        },
        addEventListener: view.addEventListener.bind(view),
        evaluate: opener.evaluate,
        cdp: opener.cdp,
      },
      new URL(initialUrl).origin,
      (message) => console.error(message)
    )
  );
}

type DriverParts = {
  readonly options: ReturnType<typeof parseBrowserDeviceOptions>;
  readonly backend: Bun.WebView.Backend;
  readonly diagnostics: ReturnType<typeof browserCallDiagnostics>;
  readonly opener: ReturnType<typeof serializeOpenerCdp>;
  readonly chrome: ReturnType<typeof createChromeControls> | undefined;
};

function openDriver(parts: DriverParts): BunWebviewDriver {
  const { options, backend, diagnostics, opener, chrome } = parts;
  return new BunWebviewDriver({
    view: diagnostics.view(opener, 'opener'),
    ...(chrome !== undefined && {
      readDocumentVisibility: chromeDocumentVisibility(opener, diagnostics),
      activateView: chrome.activateView,
    }),
    baseUrl: options.initialUrl,
    drawnBoxes: true,
    ...(options.actorId === undefined ? {} : { actorId: options.actorId }),
    popupOptions: {
      backend,
      dataStore: options.dataStore,
      createView: (init) => diagnostics.view(new Bun.WebView(init), 'popup'),
    },
    timers: wallTimers,
  });
}

serveBrowserProcess(async (raw: unknown) => {
  const options = parseBrowserDeviceOptions(raw);
  const backend: Bun.WebView.Backend =
    process.platform === 'darwin' ? 'webkit' : { type: 'chrome', url: false };
  const view = new Bun.WebView({
    width: 390,
    height: 844,
    backend,
    dataStore: options.dataStore,
    console: (type: string, ...args: unknown[]) => {
      console.error('[page]', type, ...args.map((a) => (typeof a === 'string' ? a : (JSON.stringify(a) ?? String(a))).slice(0, 2500)));
    },
  });
  const diagnostics = browserCallDiagnostics(wallClock, wallTimers);
  const documentLoad = chromeDocumentLoad(view);
  const serializedOpener = serializeOpenerCdp(crashAwareView(view));
  const chrome =
    backend !== 'webkit'
      ? createChromeControls(
          view,
          serializedOpener,
          diagnostics,
          new URL(options.initialUrl).origin
        )
      : undefined;
  if (chrome !== undefined) await view.navigate('about:blank');
  if (chrome !== undefined) {
    await serializedOpener.cdp('Page.enable', {});
    await serializedOpener.cdp('Page.addScriptToEvaluateOnNewDocument', { source: await Bun.file('/var/tmp/claude-1000/-home-chris-vouga--t3-worktrees-gamezilla-t3-eef3ed91-6a2c097cadd93673/ac178fb9-57d8-4fe0-98e3-ccf3684b4171/scratchpad/arrival/page-hook-row.js').text() });
  }
  const layout = await openLayout(
    view,
    serializedOpener,
    chrome !== undefined,
    options.initialUrl
  );
  const frames =
    chrome === undefined
      ? undefined
      : await openFrames(view, serializedOpener, options.initialUrl);
  const driver = openDriver({
    options,
    backend,
    diagnostics,
    opener: serializedOpener,
    chrome,
  });
  return {
    view,
    driver,
    layout,
    ...(frames !== undefined && { frames }),
    ...(chrome !== undefined && {
      screencast: chrome.screencast,
      documentLoad,
      setOffline: chrome.setOffline,
      readExposedControl: chrome.readExposedControl,
      activateBeforeNavigate: chrome.activateView,
    }),
    traceCall: diagnostics.traceCall,
    lookAfterPress: lookAfterPress(wallClock, wallTimers),
    close: () => driver.close(),
  };
});
