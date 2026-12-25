import { isBlank } from '@libs/competitive-intelligence-shared-ts/capture-signature';
import {
  type Journey,
  type JourneyOutcome,
  type Manifest,
  type StagedCapture,
  type Step,
  VIEWPORTS,
} from '@libs/competitive-intelligence-shared-ts/exploration-manifest';
import {
  crawlDelayMs,
  RESEARCH_AGENTS,
  robotsAllows,
  VISITOR_AGENTS,
} from '@libs/competitive-intelligence-shared-ts/robots-policy';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';
import { differenceHash, sha256Of, toEvidenceImage } from './image-fingerprint';
import { readLandmarks } from './page-landmarks';

export type ExplorerPorts = {
  readonly browser: Browser;
  readonly now: () => string;
  readonly report: (line: string) => void;
  readonly save: (name: string, bytes: Uint8Array) => string;
  readonly robots: (origin: string) => Promise<string>;
  readonly resolveUrl: (url: string) => string;
  readonly redact: (text: string) => string;
  readonly ourOrigin: string | undefined;
  readonly lastVisits: Map<string, number>;
  readonly pauseMs: number;
  readonly timeoutMs: number;
};

class AccessRefused extends Error {}

type Session = {
  readonly manifest: Manifest;
  readonly journey: Journey;
  readonly ports: ExplorerPorts;
  readonly pages: ReadonlyMap<string, Page>;
  readonly memory: Map<string, string>;
  readonly captures: StagedCapture[];
  readonly refusals: string[];
};

const CHALLENGE =
  /just a moment|attention required|verify you are human|access denied|are you a robot/i;

type Target = {
  readonly role?: Parameters<Page['getByRole']>[0] | undefined;
  readonly name?: string | undefined;
  readonly text?: string | undefined;
  readonly selector?: string | undefined;
  readonly exact?: boolean | undefined;
  readonly nth?: number | undefined;
};

function locate(page: Page, target: Target): Locator {
  const exact = target.exact ?? false;
  const found =
    target.selector !== undefined
      ? page.locator(target.selector)
      : target.role !== undefined
        ? page.getByRole(
            target.role,
            target.name === undefined ? {} : { name: target.name, exact }
          )
        : page.getByText(target.text ?? target.name ?? '', { exact });
  return found.nth(target.nth ?? 0);
}

async function assertPermitted(page: Page, status: number): Promise<void> {
  const title = await page.title();
  if (status === 403 || status === 429 || status === 503)
    throw new AccessRefused(`HTTP ${String(status)}`);
  if (CHALLENGE.test(title)) throw new AccessRefused(`challenge: ${title}`);
  const widget = page.locator('iframe[src*="challenges.cloudflare.com"]');
  if (await widget.first().isVisible())
    throw new AccessRefused('the page asks for a human check');
}

function recall(session: Session, text: string): string {
  return text.replaceAll(
    /\{([a-z0-9-]+)\}/g,
    (whole, key: string) => session.memory.get(key) ?? whole
  );
}

function agentsFor(origin: string, ports: ExplorerPorts): readonly string[] {
  return origin === ports.ourOrigin ? VISITOR_AGENTS : RESEARCH_AGENTS;
}

async function guardNavigations(
  page: Page,
  ports: ExplorerPorts,
  refusals: string[]
): Promise<void> {
  await page.route('**/*', async (route) => {
    const request = route.request();
    if (!request.isNavigationRequest() || request.frame() !== page.mainFrame())
      return route.fallback();
    const url = request.url();
    if (!url.startsWith('http')) return route.fallback();
    const { origin, pathname } = new URL(url);
    const rules = await ports.robots(origin);
    if (robotsAllows(rules, url, agentsFor(origin, ports)))
      return route.fallback();
    refusals.push(`robots.txt disallows ${pathname}`);
    return route.abort();
  });
}

async function waitForTurn(
  page: Page,
  origin: string,
  ports: ExplorerPorts
): Promise<void> {
  const delay = crawlDelayMs(
    await ports.robots(origin),
    agentsFor(origin, ports)
  );
  const now = Date.parse(ports.now());
  const next = (ports.lastVisits.get(origin) ?? 0) + delay;
  ports.lastVisits.set(origin, Math.max(now, next));
  if (next > now) await page.waitForTimeout(next - now);
}

async function visit(session: Session, page: Page, raw: string): Promise<void> {
  const { ports } = session;
  const url = ports.resolveUrl(recall(session, raw));
  await waitForTurn(page, new URL(url).origin, ports);
  const response = await page.goto(url, {
    waitUntil: 'domcontentloaded',
    timeout: ports.timeoutMs * 2,
  });
  await assertPermitted(page, response?.status() ?? 200);
  await page
    .waitForLoadState('load', { timeout: ports.timeoutMs })
    .catch((error: unknown) =>
      ports.report(`slow load: ${String(error).split('\n')[0] ?? ''}`)
    );
}

async function pointIn(
  page: Page,
  selector: string,
  at: { readonly x: number; readonly y: number }
): Promise<{ x: number; y: number }> {
  const box = await page.locator(selector).first().boundingBox();
  if (box === null) throw new Error(`${selector} is not visible`);
  return { x: box.x + box.width * at.x, y: box.y + box.height * at.y };
}

async function drag(
  page: Page,
  step: Extract<Step, { do: 'drag' }>
): Promise<void> {
  const points: { x: number; y: number }[] = [];
  for (const at of step.path)
    points.push(await pointIn(page, step.selector, at));
  const [first, ...rest] = points;
  if (first === undefined) return;
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (const next of rest) await page.mouse.move(next.x, next.y, { steps: 8 });
  await page.mouse.up();
}

async function capture(
  session: Session,
  page: Page,
  step: Extract<Step, { do: 'capture' }>
): Promise<void> {
  const { manifest, journey, ports } = session;
  const viewport = VIEWPORTS[journey.viewport];
  const png = await page.screenshot({
    animations: 'disabled',
    caret: 'hide',
    mask: manifest.mask.map((selector) => page.locator(selector)),
    maskColor: 'gray',
    timeout: ports.timeoutMs,
  });
  const landmarks = await readLandmarks(page, manifest);
  if (isBlank({ landmarks, dhash: await differenceHash(png) }))
    throw new Error(`${step.id}: the page is still blank`);
  const image = await toEvidenceImage(png);
  const id = `${manifest.competitor}.${journey.id}.${step.id}`;
  session.captures.push({
    id,
    step: `${journey.id}.${step.id}`,
    title: step.title,
    screen: step.screen,
    describes: step.describes,
    limitations: step.limitations ?? [],
    url: ports.redact(page.url().split(/[?#]/)[0] ?? ''),
    capturedAt: ports.now(),
    actor: step.actor ?? journey.actors[0] ?? 'player',
    game: journey.game,
    platform: viewport.platform,
    viewport: { width: viewport.width, height: viewport.height },
    landmarks: landmarks.map(ports.redact),
    sha256: sha256Of(image),
    dhash: await differenceHash(image),
    file: ports.save(`${id}.webp`, image),
  });
}

async function remember(
  session: Session,
  page: Page,
  step: Extract<Step, { do: 'remember' }>
): Promise<void> {
  const value =
    step.from === 'url'
      ? page.url()
      : step.from === 'value'
        ? await locate(page, step).inputValue()
        : await locate(page, step).innerText();
  session.memory.set(step.as, value.trim());
}

const INPUTS = new Set<Step['do']>([
  'click',
  'fill',
  'select',
  'press',
  'tap-at',
  'drag',
  'scroll',
]);

type InputStep = Extract<
  Step,
  { do: 'click' | 'fill' | 'select' | 'press' | 'tap-at' | 'drag' | 'scroll' }
>;

function isInput(step: Step): step is InputStep {
  return INPUTS.has(step.do);
}

async function operate(
  session: Session,
  page: Page,
  step: InputStep
): Promise<void> {
  const timeout = session.ports.timeoutMs;
  switch (step.do) {
    case 'click':
      return locate(page, step).click({ timeout });
    case 'fill':
      return locate(page, step).fill(recall(session, step.value), { timeout });
    case 'select':
      await locate(page, step).selectOption(step.value, { timeout });
      return;
    case 'press':
      return page.keyboard.press(step.key);
    case 'tap-at': {
      const at = await pointIn(page, step.selector, step.at);
      return page.mouse.click(at.x, at.y);
    }
    case 'drag':
      return drag(page, step);
    case 'scroll':
      return page.mouse.wheel(0, step.pixels);
  }
}

async function perform(
  session: Session,
  page: Page,
  step: Step
): Promise<void> {
  if (isInput(step)) return operate(session, page, step);
  switch (step.do) {
    case 'goto':
      return visit(session, page, step.url);
    case 'wait':
      return page.waitForTimeout(step.ms);
    case 'wait-for':
      return locate(page, step).waitFor({ timeout: session.ports.timeoutMs });
    case 'remember':
      return remember(session, page, step);
    case 'capture':
      return capture(session, page, step);
  }
}

function assertNotRefused(session: Session): void {
  const refusal = session.refusals[0];
  if (refusal !== undefined) throw new AccessRefused(refusal);
}

function pageOf(session: Session, step: Step): Page {
  const actor = step.actor ?? session.journey.actors[0] ?? 'player';
  return present(session.pages.get(actor), `page for ${actor}`);
}

async function performStep(session: Session, step: Step): Promise<void> {
  const page = pageOf(session, step);
  try {
    await perform(session, page, step);
  } catch (error) {
    assertNotRefused(session);
    if (step.optional !== true || error instanceof AccessRefused) throw error;
  }
  if (step.do !== 'capture' && step.do !== 'remember')
    await page.waitForTimeout(session.ports.pauseMs);
  assertNotRefused(session);
}

async function openPages(
  ports: ExplorerPorts,
  journey: Journey,
  refusals: string[]
): Promise<{ pages: Map<string, Page>; contexts: BrowserContext[] }> {
  const { width, height } = VIEWPORTS[journey.viewport];
  const pages = new Map<string, Page>();
  const contexts: BrowserContext[] = [];
  for (const actor of journey.actors) {
    const context = await ports.browser.newContext({
      viewport: { width, height },
      locale: 'en-US',
      hasTouch: journey.viewport !== 'desktop',
      isMobile: journey.viewport === 'phone',
    });
    contexts.push(context);
    const page = await context.newPage();
    await guardNavigations(page, ports, refusals);
    pages.set(actor, page);
  }
  return { pages, contexts };
}

function describe(error: unknown, step: Step | undefined): string {
  const message = error instanceof Error ? error.message : String(error);
  const first = message.split('\n').slice(0, 2).join(' ').slice(0, 240);
  return `${step === undefined ? 'open' : JSON.stringify(step).slice(0, 120)}: ${first}`;
}

export async function exploreJourney(
  manifest: Manifest,
  journey: Journey,
  ports: ExplorerPorts
): Promise<JourneyOutcome> {
  const refusals: string[] = [];
  const { pages, contexts } = await openPages(ports, journey, refusals);
  const session: Session = {
    manifest,
    journey,
    ports,
    pages,
    memory: new Map(),
    captures: [],
    refusals,
  };
  let current: Step | undefined;
  try {
    for (const step of journey.steps) {
      current = step;
      await performStep(session, step);
    }
    return { status: 'done', captures: session.captures };
  } catch (error) {
    return {
      status: error instanceof AccessRefused ? 'refused' : 'failed',
      captures: session.captures,
      detail: describe(error, current),
    };
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
}
