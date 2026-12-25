// @io-wall-ok timers network filesystem process environment
import { type ChildProcess, spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  COMPARISON_VIEWPORT,
  composeComparison,
  type Shot,
} from '@platform/ui-evidence-server/comparison';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import {
  COMPETITOR_CATALOG,
  competitorScreens,
} from '../storybook/competitor-screens';
import { storybookNetwork } from '../storybook/network';

const repoRoot = resolve(import.meta.dirname, '../../../..');
const harness = join(repoRoot, 'product/developer-tools/storybook-harness');
const outDir = join(harness, '.cache/competitor-screen-comparison');
const STORYBOOK_WAIT_MS = 180_000;
const STORYBOOK_POLL_MS = 500;
const STORYBOOK_MAX_POLLS = STORYBOOK_WAIT_MS / STORYBOOK_POLL_MS;

type StorybookManifest = {
  readonly pid: number;
  readonly status: string;
};

function isStorybookManifest(value: unknown): value is StorybookManifest {
  return (
    typeof value === 'object' &&
    value !== null &&
    'pid' in value &&
    typeof value.pid === 'number' &&
    'status' in value &&
    typeof value.status === 'string'
  );
}

async function probeStorybook(url: string): Promise<string | true> {
  try {
    const response = await fetch(`${url}/iframe.html`, {
      signal: AbortSignal.timeout(2000),
    });
    return response.ok ? true : `HTTP ${response.status}`;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

async function waitForStorybook(url: string): Promise<void> {
  let last = 'no response';
  for (let poll = 0; poll < STORYBOOK_MAX_POLLS; poll++) {
    const outcome = await probeStorybook(url);
    if (outcome === true) return;
    last = outcome;
    await new Promise((resolveDelay) =>
      setTimeout(resolveDelay, STORYBOOK_POLL_MS)
    );
  }
  throw new Error(`Storybook did not answer at ${url}: ${last}`);
}

function storybookAlreadyRunning(): boolean {
  const manifestPath = join(harness, '.cache/storybook-dev.json');
  if (!existsSync(manifestPath)) return false;
  const parsed: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (!isStorybookManifest(parsed)) return false;
  if (parsed.status === 'stopped') return false;
  try {
    process.kill(parsed.pid, 0);
    return true;
  } catch {
    return false;
  }
}

function storybookCli(): string {
  const root = resolve(import.meta.dirname, '../../../..');
  const linked = join(root, 'node_modules/.bun');
  const entries = existsSync(linked)
    ? readdirSync(linked).filter((name) => name.startsWith('storybook@'))
    : [];
  const installed = entries
    .map((name) => join(linked, name, 'node_modules/storybook/package.json'))
    .find((path) => existsSync(path));
  if (!installed)
    throw new Error(
      'Storybook is not installed. Run bun install from the repository root.'
    );
  const require = createRequire(installed);
  return join(
    dirname(require.resolve('storybook/package.json')),
    'dist/bin/dispatcher.js'
  );
}

function startStorybook(): ChildProcess {
  const network = storybookNetwork(process.env);
  return spawn(
    process.execPath,
    [
      storybookCli(),
      'dev',
      '--ci',
      '--no-open',
      '--exact-port',
      '-c',
      'storybook',
      '--host',
      network.host,
      '-p',
      String(network.port),
    ],
    { cwd: harness, stdio: 'inherit' }
  );
}

async function captureStory(
  page: import('@playwright/test').Page,
  baseUrl: string,
  storyId: string
): Promise<Shot> {
  {
    const url = `${baseUrl}/iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story`;
    const failed = await page.goto(url, { waitUntil: 'domcontentloaded' });
    if (failed && !failed.ok())
      throw new Error(`${storyId} returned HTTP ${failed.status()}`);
    const root = page.locator('#storybook-root');
    await root.waitFor({ state: 'attached', timeout: 60_000 });
    await page.waitForFunction(
      () => {
        const canvas = document.querySelector('#storybook-root');
        return (
          canvas?.getAttribute('data-story-ready') === 'true' ||
          canvas?.getAttribute('data-story-status') === 'error'
        );
      },
      undefined,
      { timeout: 60_000 }
    );
    const status = await root.getAttribute('data-story-status');
    if (status === 'error') {
      const detail = await root.getAttribute('data-story-error');
      const body = (await page.locator('body').innerText()).slice(0, 400);
      throw new Error(
        `${storyId} failed to render${detail ? `: ${detail}` : ''}\n${body}`
      );
    }
    const buffer = await page.screenshot({ type: 'png' });
    return {
      buffer,
      width: COMPARISON_VIEWPORT.width,
      height: COMPARISON_VIEWPORT.height,
    };
  }
}

async function readScreenshot(file: string): Promise<Shot> {
  const path = join(repoRoot, COMPETITOR_CATALOG, file);
  if (!existsSync(path))
    throw new Error(
      `Missing competitor screenshot ${COMPETITOR_CATALOG}/${file}`
    );
  const image = sharp(path);
  const meta = await image.metadata();
  return {
    buffer: await image.png().toBuffer(),
    width: meta.width ?? COMPARISON_VIEWPORT.width,
    height: meta.height ?? COMPARISON_VIEWPORT.height,
  };
}

type Screen = (typeof competitorScreens)[number];

function assertScreenCatalog(): void {
  const seen = new Set<string>();
  for (const screen of competitorScreens) {
    if (seen.has(screen.screenshot))
      throw new Error(`Duplicate screenshot ${screen.screenshot}`);
    seen.add(screen.screenshot);
    if (!screen.story.includes('--'))
      throw new Error(`${screen.story} is not a story id`);
  }
}

async function comparisonSection(
  page: import('@playwright/test').Page,
  baseUrl: string,
  screen: Screen,
  firstShot: Shot | undefined
): Promise<string[]> {
  const stem = screen.screenshot.replace(/\.png$/i, '');
  const file = `${stem}.png`;
  process.stdout.write(`${screen.label}\n`);
  const [ours, theirs] = await Promise.all([
    firstShot ?? captureStory(page, baseUrl, screen.story),
    readScreenshot(screen.screenshot),
  ]);
  const png = await composeComparison(ours, theirs, 'Ours', screen.label);
  writeFileSync(join(outDir, file), png);
  return [
    `## ${screen.label}`,
    '',
    `${screen.storyTitle} (\`${screen.story}\`)`,
    '',
    `![${screen.label}: ours beside ${screen.label}](./${file})`,
    '',
  ];
}

async function writeComparison(
  page: import('@playwright/test').Page,
  baseUrl: string
): Promise<void> {
  const first = competitorScreens[0];
  const firstShot = first
    ? await captureStory(page, baseUrl, first.story)
    : undefined;
  removeTree(outDir, { whenLocked: 'leave' });
  mkdirSync(outDir, { recursive: true });
  const lines = [
    '# Competitor screen comparison',
    '',
    'Ours on the left, the competitor on the right. Generated from `product/developer-tools/storybook-harness/storybook/competitor-screens.ts`.',
    '',
  ];
  for (const screen of competitorScreens) {
    lines.push(
      ...(await comparisonSection(
        page,
        baseUrl,
        screen,
        screen === first ? firstShot : undefined
      ))
    );
  }
  writeFileSync(join(outDir, 'comparison.md'), lines.join('\n'));
  process.stdout.write(`${outDir}\n`);
}

async function stopStorybook(child: ChildProcess | null): Promise<void> {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null)
    return;
  await new Promise<void>((resolveExit) => {
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolveExit();
    });
    child.kill('SIGTERM');
  });
}

async function main(): Promise<void> {
  assertScreenCatalog();
  const network = storybookNetwork(process.env);
  const baseUrl = `http://${network.host}:${network.port}`;
  const owned = !storybookAlreadyRunning();
  const child = owned ? startStorybook() : null;
  try {
    await waitForStorybook(baseUrl);
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({
        viewport: {
          width: COMPARISON_VIEWPORT.width,
          height: COMPARISON_VIEWPORT.height,
        },
        deviceScaleFactor: 1,
      });
      await writeComparison(page, baseUrl);
    } finally {
      await browser.close();
    }
  } finally {
    await stopStorybook(child);
  }
}

await main();
