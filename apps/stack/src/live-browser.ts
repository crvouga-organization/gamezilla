import type { Driver } from '@platform/ui-testing-shared/driver';
import { createBrowserNavigation } from '@product/test-world-harness/browser-navigation';
// @io-wall-ok environment timers

import { join } from 'node:path';
import { assert } from '@platform/assert-shared/singleton';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import type { HttpClient } from '@platform/http-client-shared/types';
import { createLogger } from '@platform/logger-shared/logger';
import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import { writeUtf8 } from '@platform/object-store-shared/helpers';
import { createIsolatedProcess } from '@platform/os-server/wall-isolated-process';
import type { IsolatedWorker } from '@platform/os-server/wall-isolated-worker';
import type { Screencast } from '@platform/ui-testing-bun-webview-server/chrome-screencast';
import { connectIsolatedBrowser } from '@platform/ui-testing-bun-webview-server/wall-io';
import type { JourneyBrowser } from '@product/app-shell-harness/journey-types';
import {
  type CdpSession,
  nativeHealthEvidence,
} from './browser-network-evidence';

export const EVIDENCE_DIR =
  process.env['CRITICAL_JOURNEY_EVIDENCE_DIR'] ??
  join(import.meta.dir, '../.cache/critical-journeys');

export type LiveTarget = {
  readonly googleAuthorizationOrigin: string;
  readonly webOrigin: string;
  readonly apiOrigin: string;
  readonly oauthCallbackOrigin: string;
  readonly http: HttpClient;
};

export type Device = {
  readonly screencast: Screencast;
  readonly apiOrigin: string;
  readonly view: Pick<Bun.WebView, 'navigate' | 'evaluate' | 'cdp'> & {
    screenshot(options: { encoding: 'buffer' }): Promise<Buffer>;
  };
  readonly driver: Driver;
  beginFailureCleanup(): Promise<void>;
  readonly console: string[];
  readonly network: string[];
  close(): Promise<void>;
};

export async function openDevice(
  target: Pick<LiveTarget, 'webOrigin' | 'apiOrigin'>,
  spawn: () => IsolatedWorker = () =>
    createIsolatedProcess(
      new URL('./isolated-browser-entry.ts', import.meta.url)
    )
): Promise<Device> {
  const browser = await connectIsolatedBrowser(
    { webOrigin: target.webOrigin, apiOrigin: target.apiOrigin },
    spawn()
  );
  return { ...browser, apiOrigin: target.apiOrigin };
}

export async function readLocation(
  view: Pick<Bun.WebView, 'evaluate'>
): Promise<string> {
  const href = await view.evaluate('location.href');
  return typeof href === 'string' ? href : '';
}

const ADDRESS_SELECTED_MS = 1_000;

export async function takeAddress(
  view: Pick<Bun.WebView, 'evaluate'>
): Promise<string> {
  await view.evaluate("window.dispatchEvent(new Event('blur'))");
  await Bun.sleep(ADDRESS_SELECTED_MS);
  await view.evaluate("window.dispatchEvent(new Event('focus'))");
  return readLocation(view);
}

export async function emulateOffline(view: CdpSession): Promise<void> {
  await view.cdp('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
}

export function journeyBrowser(
  device: Device,
  target: LiveTarget
): JourneyBrowser {
  return {
    googleAuthorizationOrigin: target.googleAuthorizationOrigin,
    oauthCallbackOrigin: target.oauthCallbackOrigin,
    ...createBrowserNavigation({
      readUrl: async () => {
        const { entries, currentIndex } = await device.view.cdp<{
          entries: { url: string }[];
          currentIndex: number;
        }>('Page.getNavigationHistory');
        return entries[currentIndex]?.url ?? '';
      },
      clock: wallClock,
      timers: wallTimers,
    }),
  };
}

async function pageUrl(device: Device): Promise<string> {
  try {
    return String(await device.view.evaluate('location.href'));
  } catch {
    return '(unknown)';
  }
}

type EvidenceStore = ReturnType<typeof createNodeFsObjectStore>;

const evidenceLog = createLogger({
  name: 'live-browser:evidence',
  now: () => wallClock.now(),
});

function connectionProbeScript(apiOrigin: string): string {
  return `(async () => {
      const state = {
        online: navigator.onLine,
        offlinePreference: localStorage.getItem('app.prefs/work-offline'),
        requests: performance.getEntriesByType('resource').map(entry => ({
          url: new URL(entry.name).origin + new URL(entry.name).pathname,
          status: entry.responseStatus,
          duration: entry.duration
        }))
      };
      try {
        const response = await fetch(${JSON.stringify(`${apiOrigin}/api/health`)}, {
          signal: AbortSignal.timeout(5000)
        });
        state.health = { status: response.status, body: await response.text() };
      } catch (error) {
        state.health = { error: String(error) };
      }
      return JSON.stringify(state);
    })()`;
}

async function errorSummary(
  id: string,
  device: Device,
  error: unknown
): Promise<string> {
  const message =
    error instanceof Error ? (error.stack ?? error.message) : String(error);
  return `scenario: ${id}\nurl: ${await pageUrl(device)}\n\n${message}\n`;
}

async function writeConnectionEvidence(
  store: EvidenceStore,
  key: string,
  device: Device
): Promise<void> {
  const connection = await device.view.evaluate(
    connectionProbeScript(device.apiOrigin)
  );
  await writeUtf8(store, key, String(connection));
}

async function writeScreenshotEvidence(
  store: EvidenceStore,
  key: string,
  device: Device
): Promise<void> {
  const png = await device.view.screenshot({ encoding: 'buffer' });
  const size = png.byteLength;
  assert.nonNegativeInteger(
    size,
    'screenshot PNG byte length must be a nonnegative integer'
  );
  const bytes = new Uint8Array(size);
  bytes.set(png);
  await store.put(key, bytes, 'image/png');
}

async function writePageHtmlEvidence(
  store: EvidenceStore,
  key: string,
  device: Device
): Promise<void> {
  const html = await device.driver.snapshotHtml();
  if (html === null) return;
  await writeUtf8(store, key, html, 'text/html; charset=utf-8');
}

async function captureOptionalEvidence(
  step: string,
  capture: () => Promise<void>
): Promise<void> {
  try {
    await capture();
  } catch (error) {
    evidenceLog.warn('evidence step failed', { step, error: String(error) });
  }
}

export async function saveEvidence(
  id: string,
  device: Device,
  error: unknown,
  http: HttpClient
): Promise<string> {
  const store = createNodeFsObjectStore({
    rootDir: EVIDENCE_DIR,
    fs: wallNodeFs(),
    layout: 'tree',
  });
  const key = (name: string): string => `${id}/${name}`;
  await writeUtf8(
    store,
    key('error.txt'),
    await errorSummary(id, device, error)
  );
  await writeUtf8(
    store,
    key('native-health.json'),
    await nativeHealthEvidence(
      http,
      `${device.apiOrigin}/api/health`,
      wallTimers
    )
  );
  await captureOptionalEvidence('connection', () =>
    writeConnectionEvidence(store, key('connection.json'), device)
  );
  await writeUtf8(store, key('console.log'), `${device.console.join('\n')}\n`);
  await writeUtf8(store, key('network.log'), `${device.network.join('\n')}\n`);
  await captureOptionalEvidence('screenshot', () =>
    writeScreenshotEvidence(store, key('screenshot.png'), device)
  );
  await captureOptionalEvidence('html', () =>
    writePageHtmlEvidence(store, key('page.html'), device)
  );
  return join(EVIDENCE_DIR, id);
}
