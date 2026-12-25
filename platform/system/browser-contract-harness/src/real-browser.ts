// @io-wall-ok filesystem
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { BrowserContext, Page } from '@playwright/test';
import { chromium, firefox, webkit } from '@playwright/test';
import {
  killProgramsUsing,
  pause,
  startChromiumProgram,
  temporaryFolder,
} from './browser-process';
import type { ContractBrowser, EngineName } from './contract';
import { readyIn, tabOn } from './driven-tab';

const STOP_MS = 3_000;

type Running = {
  readonly context: BrowserContext;
  readonly openPage: (url: string) => Promise<Page>;
  readonly stop: () => Promise<void>;
};

async function startChromium(folder: string): Promise<Running> {
  const program = await startChromiumProgram(chromiumProgram(), folder);
  const browser = await chromium.connectOverCDP(program.address, {
    noDefaults: true,
  });
  const [context] = browser.contexts();
  if (context === undefined) throw new Error('Chromium has no window');
  if (context.pages().length === 0) await context.waitForEvent('page');
  const control = await browser.newBrowserCDPSession();
  return {
    context,
    openPage: async (url) => {
      const opened = context.waitForEvent('page');
      await control.send('Target.createTarget', { url, newWindow: true });
      return opened;
    },
    stop: async () => {
      if (!program.isOver())
        await control.send('Browser.close').catch(() => undefined);
      await program.over;
    },
  };
}

function chromiumProgram(): string {
  return chromium
    .executablePath()
    .replace('chromium_headless_shell-', 'chromium-')
    .replace(
      /chrome-headless-shell(-[^/]+)?\/chrome-headless-shell$/,
      'chrome$1/chrome'
    );
}

async function startOther(
  engine: 'firefox' | 'webkit',
  folder: string
): Promise<Running> {
  const context =
    engine === 'webkit'
      ? await webkit.launchPersistentContext(folder)
      : await firefox.launchPersistentContext(folder, {
          firefoxUserPrefs: {
            'fission.bfcacheInParent': true,
            'browser.sessionhistory.max_total_viewers': 8,
          },
        });
  return {
    context,
    openPage: async (url) => {
      const page = await context.newPage();
      await page.goto(url);
      return page;
    },
    stop: () => context.close().catch(() => undefined),
  };
}

function start(engine: EngineName, folder: string): Promise<Running> {
  return engine === 'chromium'
    ? startChromium(folder)
    : startOther(engine, folder);
}

export async function withRealBrowser(
  { engine, url }: { readonly engine: EngineName; readonly url: string },
  play: (browser: ContractBrowser) => Promise<JsonValue>
): Promise<JsonValue> {
  const folder = mkdtempSync(join(temporaryFolder, `contract-${engine}-`));
  const life = { running: await start(engine, folder) };
  const browser: ContractBrowser = {
    open: async ({ hasStorage } = { hasStorage: true }) => {
      const page = await life.running.openPage(
        hasStorage ? url : `${url}without-storage`
      );
      await readyIn(page);
      return tabOn(page, url, life.running.context);
    },
    pause,
    restart: async (how) => {
      await (how === 'killed'
        ? killProgramsUsing(folder)
        : life.running.stop());
      life.running = await start(engine, folder);
    },
  };
  try {
    return await play(browser);
  } finally {
    await Promise.race([life.running.stop(), pause(STOP_MS)]);
    await killProgramsUsing(folder);
    removeTree(folder, { whenLocked: 'leave' });
  }
}
