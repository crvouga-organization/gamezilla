import type { CDPSession, Page } from '@playwright/test';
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

export type StepCategory =
  | 'launch'
  | 'tab-cold'
  | 'tab-warm'
  | 'nav-forward'
  | 'nav-back'
  | 'sheet'
  | 'space-enter'
  | 'space-game-open'
  | 'space-game-back'
  | 'game-action'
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
  readonly traceTasks?: readonly LongTaskBreakdown[] | undefined;
};

type CdpMetricMap = Record<string, number>;

async function readCdpMetrics(cdp: CDPSession): Promise<CdpMetricMap> {
  const reply = await cdp.send('Performance.getMetrics');
  const map: CdpMetricMap = {};
  for (const metric of reply.metrics) {
    map[metric.name] = metric.value;
  }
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

function summarizeProbe(
  id: string,
  category: StepCategory,
  wallMs: number,
  probe: WindowProbeSnapshot,
  before: CdpMetricMap,
  after: CdpMetricMap,
  traceTasks?: readonly LongTaskBreakdown[]
): StepSample {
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
  readonly tracePattern: RegExp | null;
  readonly samples: StepSample[];
};

export async function waitSettled(page: Page, frames = 2): Promise<void> {
  await page.evaluate(
    (count) =>
      (
        globalThis as unknown as {
          __perfProbe?: { waitPainted(n: number): Promise<number> };
        }
      ).__perfProbe?.waitPainted(count),
    frames
  );
}

export async function measureInteraction(
  ctx: MeasureContext,
  id: string,
  category: StepCategory,
  act: () => Promise<void>,
  waitReady: () => Promise<void>
): Promise<StepSample> {
  await waitSettled(ctx.page, 2);
  const before = await readCdpMetrics(ctx.cdp);
  await ctx.page.evaluate(() =>
    (
      globalThis as unknown as { __perfProbe: { beginWindow(): number } }
    ).__perfProbe.beginWindow()
  );

  let wallMs = 0;
  let paintedAtMs: number | null = null;
  const execute = async (): Promise<void> => {
    const started = performance.now();
    await act();
    await waitReady();
    paintedAtMs = await ctx.page.evaluate(() =>
      (
        globalThis as unknown as {
          __perfProbe: { markPainted(): Promise<number> };
        }
      ).__perfProbe.markPainted()
    );
    wallMs = performance.now() - started;
  };

  let traceTasks: readonly LongTaskBreakdown[] | undefined;
  if (ctx.tracePattern?.test(id) === true) {
    const events = await traceWindow(ctx.cdp, execute);
    traceTasks = summarizeLongTasks(events, 16);
  } else {
    await execute();
  }

  // Allow Chrome to dispatch pending Event Timing & LoAF observer callbacks
  await waitSettled(ctx.page, 2);
  const after = await readCdpMetrics(ctx.cdp);
  const probe = await ctx.page.evaluate(() =>
    (
      globalThis as unknown as {
        __perfProbe: { endWindow(): WindowProbeSnapshot };
      }
    ).__perfProbe.endWindow()
  );

  const clickToPaintMs =
    paintedAtMs !== null && probe.firstInputAt !== null
      ? Math.max(0, paintedAtMs - probe.firstInputAt)
      : wallMs;
  const sample = summarizeProbe(
    id,
    category,
    clickToPaintMs,
    probe,
    before,
    after,
    traceTasks
  );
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
  if (ctx.tracePattern?.test('launch:cold') === true) {
    const events = await traceWindow(ctx.cdp, execute);
    traceTasks = summarizeLongTasks(events, 25);
  } else {
    await execute();
  }

  await waitSettled(ctx.page, 2);
  const after = await readCdpMetrics(ctx.cdp);
  const probe = await ctx.page.evaluate(() =>
    (
      globalThis as unknown as {
        __perfProbe: { readAll(): WindowProbeSnapshot };
      }
    ).__perfProbe.readAll()
  );
  const sample = summarizeProbe(
    'launch:cold',
    'launch',
    wallMs,
    probe,
    before,
    after,
    traceTasks
  );
  ctx.samples.push(sample);
  return sample;
}
