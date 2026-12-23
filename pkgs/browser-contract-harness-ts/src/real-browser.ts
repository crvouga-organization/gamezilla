import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { JsonValue } from '@pkgs/harness-root-shared-ts/json';
import type { BrowserContext, CDPSession, Page } from '@playwright/test';
import { chromium, firefox, webkit } from '@playwright/test';
import type { ContractBrowser, ContractTab, EngineName } from './contract';

const SCRIPTS = [
  'contract-page',
  'contract-worker',
  'contract-shared-worker',
] as const;
const PAGE =
  '<!doctype html><title>contract</title><script type="module" src="/contract-page.js"></script>';

export type ContractSite = { readonly url: string; readonly stop: () => void };

export async function serveContractSite(): Promise<ContractSite> {
  const built = await Bun.build({
    entrypoints: SCRIPTS.map((name) =>
      join(import.meta.dir, 'page', `${name}.ts`)
    ),
    target: 'browser',
    format: 'esm',
  });
  if (!built.success) throw new AggregateError(built.logs, 'no contract page');
  const scripts = new Map(
    await Promise.all(
      built.outputs.map(
        async (output) =>
          [`/${output.path.split('/').at(-1) ?? ''}`, await output.text()] as const
      )
    )
  );
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: ({ url }) => {
      const { pathname } = new URL(url);
      const script = scripts.get(pathname);
      if (script !== undefined)
        return new Response(script, {
          headers: {
            'content-type': 'text/javascript',
            'access-control-allow-origin': '*',
          },
        });
      if (pathname === '/') return html(PAGE);
      if (pathname === '/without-storage')
        return html(PAGE, { 'content-security-policy': 'sandbox allow-scripts' });
      if (pathname === '/elsewhere') return html('<title>elsewhere</title>');
      return new Response('missing', { status: 404 });
    },
  });
  return {
    url: `http://localhost:${String(server.port)}/`,
    stop: () => void server.stop(true),
  };
}

function html(text: string, headers: Readonly<Record<string, string>> = {}) {
  return new Response(text, {
    headers: { 'content-type': 'text/html', ...headers },
  });
}

type Running = {
  readonly context: BrowserContext;
  readonly openPage: (url: string) => Promise<Page>;
  readonly stop: () => Promise<void>;
};

const START_MS = 15_000;
const STOP_MS = 3_000;

async function debuggingPort(folder: string): Promise<string> {
  const file = join(folder, 'DevToolsActivePort');
  for (let waited = 0; waited < START_MS; waited += 20) {
    const port = existsSync(file) ? readFileSync(file, 'utf8').split('\n')[0] : '';
    if (port !== undefined && port !== '') return port;
    await Bun.sleep(20);
  }
  throw new Error('Chromium did not start');
}

async function startChromium(folder: string): Promise<Running> {
  rmSync(join(folder, 'DevToolsActivePort'), { force: true });
  const command = [
    chromiumProgram(),
    '--headless=new',
    '--no-first-run',
    '--no-sandbox',
    '--disable-gpu',
    '--password-store=basic',
    '--remote-debugging-port=0',
    `--user-data-dir=${folder}`,
    'about:blank',
  ];
  const started = Bun.spawn(command, { stdout: 'ignore', stderr: 'ignore' });
  const browser = await chromium.connectOverCDP(
    `http://127.0.0.1:${await debuggingPort(folder)}`,
    { noDefaults: true }
  );
  const [context] = browser.contexts();
  if (context === undefined) throw new Error('Chromium has no window');
  const control = await browser.newBrowserCDPSession();
  return {
    context,
    openPage: async (url) => {
      const opened = context.waitForEvent('page');
      await control.send('Target.createTarget', { url, newWindow: true });
      return opened;
    },
    stop: async () => {
      if (started.exitCode === null)
        await control.send('Browser.close').catch(() => undefined);
      await started.exited;
    },
  };
}

function chromiumProgram(): string {
  return chromium
    .executablePath()
    .replace('chromium_headless_shell-', 'chromium-')
    .replace(/chrome-headless-shell(-[^/]+)?\/chrome-headless-shell$/, 'chrome$1/chrome');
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

function readyIn(page: Page): Promise<unknown> {
  return page.waitForFunction(() => Reflect.has(globalThis, 'answerContract'));
}

async function setWindow(
  inspector: CDPSession,
  windowState: 'minimized' | 'normal'
): Promise<void> {
  const { windowId } = await inspector.send('Browser.getWindowForTarget');
  await inspector.send('Browser.setWindowBounds', {
    windowId,
    bounds: { windowState },
  });
}

function tabOn(page: Page, url: string, context: BrowserContext): ContractTab {
  const inspect = async (work: (inspector: CDPSession) => Promise<unknown>) => {
    const inspector = await context.newCDPSession(page);
    await work(inspector);
  };
  const setLife = (state: 'frozen' | 'active') =>
    inspect((inspector) =>
      inspector.send('Page.setWebLifecycleState', { state })
    );
  return {
    ask: (step, ...args) =>
      page.evaluate(
        ([name, values]) => {
          const answer: unknown = Reflect.get(globalThis, 'answerContract');
          if (typeof answer !== 'function') throw new Error('no contract page');
          return Reflect.apply(answer, undefined, [name, values]);
        },
        [step, args] as const
      ),
    reload: async () => {
      await page.reload();
      await readyIn(page);
    },
    leave: async () => void (await page.goto(`${url}elsewhere`)),
    comeBack: () =>
      page.evaluate(() => globalThis.history.back()).catch(() => undefined),
    close: () => page.close({ runBeforeUnload: false }),
    crash: () =>
      inspect(async (inspector) => {
        const crashed = page.waitForEvent('crash');
        void inspector.send('Page.crash').catch(() => undefined);
        await crashed;
      }),
    hide: () => inspect((inspector) => setWindow(inspector, 'minimized')),
    show: () => inspect((inspector) => setWindow(inspector, 'normal')),
    freeze: () => setLife('frozen'),
    thaw: () => setLife('active'),
  };
}

function processesOf(folder: string): readonly number[] {
  const { stdout } = Bun.spawnSync(['pgrep', '-f', folder]);
  return stdout.toString().split('\n').filter(Boolean).map(Number);
}

async function kill(folder: string): Promise<void> {
  for (const pid of processesOf(folder)) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {}
  }
  while (processesOf(folder).length > 0) await Bun.sleep(20);
}

export async function withRealBrowser(
  { engine, url }: { readonly engine: EngineName; readonly url: string },
  play: (browser: ContractBrowser) => Promise<JsonValue>
): Promise<JsonValue> {
  const folder = mkdtempSync(join(tmpdir(), `contract-${engine}-`));
  const life = { running: await start(engine, folder) };
  const browser: ContractBrowser = {
    open: async ({ hasStorage } = { hasStorage: true }) => {
      const page = await life.running.openPage(
        hasStorage ? url : `${url}without-storage`
      );
      await readyIn(page);
      return tabOn(page, url, life.running.context);
    },
    pause: (ms) => Bun.sleep(ms),
    restart: async (how) => {
      await (how === 'killed' ? kill(folder) : life.running.stop());
      life.running = await start(engine, folder);
    },
  };
  try {
    return await play(browser);
  } finally {
    await Promise.race([life.running.stop(), Bun.sleep(STOP_MS)]);
    await kill(folder);
    rmSync(folder, { recursive: true, force: true });
  }
}
