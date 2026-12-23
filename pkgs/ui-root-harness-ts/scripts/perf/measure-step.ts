// @io-wall-ok clock
import type { CDPSession, Locator, Page } from '@playwright/test';
import {
  type LongTaskBreakdown,
  summarizeLongTasks,
  traceWindow,
} from '../../storybook/long-task-trace';
import type {
  RecordedEventTiming,
  RecordedLoaf,
  WindowProbeSnapshot,
} from './page-probes';

export const PERF_TIMEOUT_MS = 12_000;

export function byTestId(page: Page, id: string): Locator {
  return page.locator(`[data-testid="${id}"] >> visible=true`).first();
}

export function anyByTestId(page: Page, id: string): Locator {
  return page.locator(`[data-testid="${id}"]`).first();
}

export async function waitVisible(locator: Locator): Promise<void> {
  await locator.waitFor({ state: 'visible', timeout: PERF_TIMEOUT_MS });
}

export async function waitHidden(locator: Locator): Promise<void> {
  await locator.waitFor({ state: 'hidden', timeout: PERF_TIMEOUT_MS });
}

export async function clickTestId(page: Page, id: string): Promise<void> {
  const target = byTestId(page, id);
  await waitVisible(target);
  await target.click();
}

export type StepCategory =
  | 'launch'
  | 'tab-cold'
  | 'tab-warm'
  | 'nav-forward'
  | 'nav-back'
  | 'space-enter'
  | 'space-game-open'
  | 'space-game-back'
  | 'game-action'
  | 'sheet'
  | 'resize'
  | 'stress';

export type StepSample = {
  readonly id: string;
  readonly category: StepCategory;
  readonly wallMs: number;
  readonly inpMs: number;
  readonly inputDelayMs: number;
  readonly processingMs: number;
  readonly presentationMs: number;
  readonly worstFrameMs: number;
  readonly worstLoafMs: number;
  readonly jankyFrames: number;
  readonly laggingFrames: number;
  readonly frozenFrames: number;
  readonly recalcStyleCount: number;
  readonly recalcStyleMs: number;
  readonly layoutCount: number;
  readonly layoutMs: number;
  readonly scriptMs: number;
  readonly taskMs: number;
  readonly domNodes: number;
  readonly domNodesDelta: number;
  readonly jsHeapMB: number;
  readonly layoutShift: number;
  readonly loafs: readonly RecordedLoaf[];
  readonly traceTasks?: readonly LongTaskBreakdown[];
};

type CdpMetricMap = Record<string, number>;

type PagePerfProbe = {
  beginWindow(): number;
  markPainted(): Promise<number>;
  endWindow(): WindowProbeSnapshot;
  readAll(): WindowProbeSnapshot;
  waitPainted(n: number): Promise<number>;
};

declare global {
  var __perfProbe: PagePerfProbe | undefined;
}

async function readCdpMetrics(cdp: CDPSession): Promise<CdpMetricMap> {
  const { metrics } = await cdp.send('Performance.getMetrics');
  const map: CdpMetricMap = {};
  for (const m of metrics) map[m.name] = m.value;
  return map;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function worstEvent(
  events: readonly RecordedEventTiming[]
): RecordedEventTiming | null {
  let best: RecordedEventTiming | null = null;
  for (const ev of events) {
    if (best === null || ev.duration > best.duration) best = ev;
  }
  return best;
}

type SummarizeProbeInput = {
  readonly id: string;
  readonly category: StepCategory;
  readonly wallMs: number;
  readonly probe: WindowProbeSnapshot;
  readonly before: CdpMetricMap;
  readonly after: CdpMetricMap;
  readonly traceTasks?: readonly LongTaskBreakdown[] | undefined;
};

function summarizeProbe(input: SummarizeProbeInput): StepSample {
  const { id, category, wallMs, probe, before, after, traceTasks } = input;
  const ev = worstEvent(probe.events);
  const maxRaf = probe.rafGaps.reduce((m, v) => Math.max(m, v), 0);
  const maxLoaf = probe.loafs.reduce((m, l) => Math.max(m, l.duration), 0);
  const worstFrameMs = round1(Math.max(maxRaf, maxLoaf));
  const jankyFrames = probe.rafGaps.filter((g) => g >= 33).length;
  const laggingFrames = Math.max(
    probe.loafs.filter((l) => l.duration >= 50).length,
    probe.rafGaps.filter((g) => g >= 50).length
  );
  const frozenFrames = Math.max(
    probe.loafs.filter((l) => l.duration >= 100).length,
    probe.rafGaps.filter((g) => g >= 100).length
  );
  const delta = (key: string): number => (after[key] ?? 0) - (before[key] ?? 0);

  return {
    id,
    category,
    wallMs: round1(wallMs),
    inpMs: round1(ev?.duration ?? 0),
    inputDelayMs: round1(ev?.inputDelay ?? 0),
    processingMs: round1(ev?.processing ?? 0),
    presentationMs: round1(ev?.presentation ?? 0),
    worstFrameMs,
    worstLoafMs: round1(maxLoaf),
    jankyFrames,
    laggingFrames,
    frozenFrames,
    recalcStyleCount: Math.max(0, Math.round(delta('RecalcStyleCount'))),
    recalcStyleMs: round1(Math.max(0, delta('RecalcStyleDuration') * 1000)),
    layoutCount: Math.max(0, Math.round(delta('LayoutCount'))),
    layoutMs: round1(Math.max(0, delta('LayoutDuration') * 1000)),
    scriptMs: round1(Math.max(0, delta('ScriptDuration') * 1000)),
    taskMs: round1(Math.max(0, delta('TaskDuration') * 1000)),
    domNodes: Math.round(after['Nodes'] ?? 0),
    domNodesDelta: Math.round(delta('Nodes')),
    jsHeapMB: round1((after['JSHeapUsedSize'] ?? 0) / (1024 * 1024)),
    layoutShift: probe.layoutShifts,
    loafs: probe.loafs,
    ...(traceTasks === undefined ? {} : { traceTasks }),
  };
}

export type MeasureContext = {
  readonly page: Page;
  readonly cdp: CDPSession;
  readonly tracePattern: string | null;
  readonly samples: StepSample[];
};

function shouldTrace(pattern: string | null, stepId: string): boolean {
  return (
    pattern !== null && stepId.toLowerCase().includes(pattern.toLowerCase())
  );
}

export type InteractionStep = {
  readonly id: string;
  readonly category: StepCategory;
  readonly act: () => Promise<void>;
  readonly waitReady: () => Promise<void>;
};

async function beginProbeWindow(page: Page): Promise<void> {
  await page.evaluate(() => globalThis.__perfProbe?.beginWindow());
}

function markProbePainted(page: Page): Promise<number> {
  return new Promise<number>((resolve) => {
    resolve(
      page.evaluate(
        () => globalThis.__perfProbe?.markPainted() ?? Promise.resolve(0)
      )
    );
  });
}

function endProbeWindow(page: Page): Promise<WindowProbeSnapshot> {
  return new Promise<WindowProbeSnapshot>((resolve) => {
    resolve(
      page.evaluate(() => {
        const probe = globalThis.__perfProbe;
        if (probe === undefined) {
          throw new Error('perf probe not installed on page');
        }
        return probe.endWindow();
      })
    );
  });
}

function readAllProbeWindow(page: Page): Promise<WindowProbeSnapshot> {
  return new Promise<WindowProbeSnapshot>((resolve) => {
    resolve(
      page.evaluate(() => {
        const probe = globalThis.__perfProbe;
        if (probe === undefined) {
          throw new Error('perf probe not installed on page');
        }
        return probe.readAll();
      })
    );
  });
}

export async function waitSettled(page: Page, frames = 2): Promise<void> {
  await page.evaluate(
    (count) => globalThis.__perfProbe?.waitPainted(count),
    frames
  );
}

export async function measureInteraction(
  ctx: MeasureContext,
  step: InteractionStep
): Promise<StepSample> {
  await waitSettled(ctx.page, 2);
  const before = await readCdpMetrics(ctx.cdp);
  await beginProbeWindow(ctx.page);

  const timing: { wallMs: number; paintedAtMs: number | null } = {
    wallMs: 0,
    paintedAtMs: null,
  };
  const execute = async (): Promise<void> => {
    const started = performance.now();
    await step.act();
    await step.waitReady();
    timing.paintedAtMs = await markProbePainted(ctx.page);
    timing.wallMs = performance.now() - started;
  };

  let traceTasks: readonly LongTaskBreakdown[] | undefined;
  if (shouldTrace(ctx.tracePattern, step.id)) {
    traceTasks = summarizeLongTasks(await traceWindow(ctx.cdp, execute), 16);
  } else {
    await execute();
  }

  await waitSettled(ctx.page, 2);
  const after = await readCdpMetrics(ctx.cdp);
  const probe = await endProbeWindow(ctx.page);
  const clickToPaintMs =
    timing.paintedAtMs !== null && probe.firstInputAt !== null
      ? Math.max(0, timing.paintedAtMs - probe.firstInputAt)
      : timing.wallMs;
  const sample = summarizeProbe({
    id: step.id,
    category: step.category,
    wallMs: clickToPaintMs,
    probe,
    before,
    after,
    traceTasks,
  });
  ctx.samples.push(sample);
  return sample;
}

export async function measureColdLaunch(
  ctx: MeasureContext,
  url: string,
  waitReady: () => Promise<void>
): Promise<StepSample> {
  const before = await readCdpMetrics(ctx.cdp);
  let wallMs = 0;
  const execute = async (): Promise<void> => {
    const started = performance.now();
    await ctx.page.goto(url, { waitUntil: 'domcontentloaded' });
    await waitReady();
    await waitSettled(ctx.page, 2);
    wallMs = performance.now() - started;
  };

  let traceTasks: readonly LongTaskBreakdown[] | undefined;
  if (shouldTrace(ctx.tracePattern, 'launch:cold')) {
    traceTasks = summarizeLongTasks(await traceWindow(ctx.cdp, execute), 25);
  } else {
    await execute();
  }

  await waitSettled(ctx.page, 2);
  const after = await readCdpMetrics(ctx.cdp);
  const probe = await readAllProbeWindow(ctx.page);
  const sample = summarizeProbe({
    id: 'launch:cold',
    category: 'launch',
    wallMs,
    probe,
    before,
    after,
    traceTasks,
  });
  ctx.samples.push(sample);
  return sample;
}
