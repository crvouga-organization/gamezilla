import type { StepCategory, StepSample } from './measure-step';
import type { RecordedLoaf } from './page-probes';

export type AggregatedStep = {
  readonly id: string;
  readonly category: StepCategory;
  readonly runs: number;
  readonly wallMedianMs: number;
  readonly wallMaxMs: number;
  readonly inpMedianMs: number;
  readonly inpMaxMs: number;
  readonly processingMedianMs: number;
  readonly presentationMedianMs: number;
  readonly worstFrameMedianMs: number;
  readonly worstFrameMaxMs: number;
  readonly laggingFramesTotal: number;
  readonly frozenFramesTotal: number;
  readonly recalcStyleCountMedian: number;
  readonly recalcStyleMedianMs: number;
  readonly layoutCountMedian: number;
  readonly layoutMedianMs: number;
  readonly scriptMedianMs: number;
  readonly domNodesMedian: number;
  readonly domNodesDeltaMedian: number;
  readonly jsHeapMedianMB: number;
  readonly worstLoaf: RecordedLoaf | null;
};

export type PerfBudget = {
  readonly inpMaxMs: number;
  readonly worstFrameMaxMs: number;
  readonly wallMaxMs: number;
  readonly allowFrozenFrames: boolean;
};

export type PerfReport = {
  readonly timestamp: string;
  readonly cpuRate: number;
  readonly viewport: string;
  readonly dist: string;
  readonly runs: number;
  readonly steps: readonly AggregatedStep[];
  readonly retention: readonly { bytes: number; nodes: number }[];
};

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return round1(sorted[mid] ?? 0);
  return round1(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
}

export function maxOf(values: readonly number[]): number {
  return round1(values.reduce((m, v) => Math.max(m, v), 0));
}

function worstLoafOf(samples: readonly StepSample[]): RecordedLoaf | null {
  let worst: RecordedLoaf | null = null;
  for (const sample of samples) {
    for (const loaf of sample.loafs) {
      if (worst === null || loaf.duration > worst.duration) worst = loaf;
    }
  }
  return worst;
}

export function aggregateRuns(
  runSamples: readonly (readonly StepSample[])[]
): readonly AggregatedStep[] {
  const order: string[] = [];
  const grouped = new Map<string, StepSample[]>();
  for (const run of runSamples) {
    for (const sample of run) {
      const bucket = grouped.get(sample.id);
      if (bucket === undefined) {
        order.push(sample.id);
        grouped.set(sample.id, [sample]);
      } else {
        bucket.push(sample);
      }
    }
  }
  return order.map((id) => {
    const items = grouped.get(id) ?? [];
    const first = items[0];
    if (first === undefined) throw new Error(`Missing samples for ${id}`);
    return {
      id,
      category: first.category,
      runs: items.length,
      wallMedianMs: median(items.map((s) => s.wallMs)),
      wallMaxMs: maxOf(items.map((s) => s.wallMs)),
      inpMedianMs: median(items.map((s) => s.inpMs)),
      inpMaxMs: maxOf(items.map((s) => s.inpMs)),
      processingMedianMs: median(items.map((s) => s.processingMs)),
      presentationMedianMs: median(items.map((s) => s.presentationMs)),
      worstFrameMedianMs: median(items.map((s) => s.worstFrameMs)),
      worstFrameMaxMs: maxOf(items.map((s) => s.worstFrameMs)),
      laggingFramesTotal: items.reduce((a, s) => a + s.laggingFrames, 0),
      frozenFramesTotal: items.reduce((a, s) => a + s.frozenFrames, 0),
      recalcStyleCountMedian: median(items.map((s) => s.recalcStyleCount)),
      recalcStyleMedianMs: median(items.map((s) => s.recalcStyleMs)),
      layoutCountMedian: median(items.map((s) => s.layoutCount)),
      layoutMedianMs: median(items.map((s) => s.layoutMs)),
      scriptMedianMs: median(items.map((s) => s.scriptMs)),
      domNodesMedian: median(items.map((s) => s.domNodes)),
      domNodesDeltaMedian: median(items.map((s) => s.domNodesDelta)),
      jsHeapMedianMB: median(items.map((s) => s.jsHeapMB)),
      worstLoaf: worstLoafOf(items),
    };
  });
}

const BUDGETS_1X: Readonly<Record<StepCategory, PerfBudget>> = {
  launch: {
    inpMaxMs: 50,
    worstFrameMaxMs: 90,
    wallMaxMs: 900,
    allowFrozenFrames: false,
  },
  'tab-cold': {
    inpMaxMs: 40,
    worstFrameMaxMs: 49,
    wallMaxMs: 120,
    allowFrozenFrames: false,
  },
  'tab-warm': {
    inpMaxMs: 32,
    worstFrameMaxMs: 40,
    wallMaxMs: 80,
    allowFrozenFrames: false,
  },
  'nav-forward': {
    inpMaxMs: 40,
    worstFrameMaxMs: 49,
    wallMaxMs: 120,
    allowFrozenFrames: false,
  },
  'nav-back': {
    inpMaxMs: 32,
    worstFrameMaxMs: 40,
    wallMaxMs: 80,
    allowFrozenFrames: false,
  },
  sheet: {
    inpMaxMs: 40,
    worstFrameMaxMs: 49,
    wallMaxMs: 100,
    allowFrozenFrames: false,
  },
  'space-enter': {
    inpMaxMs: 49,
    worstFrameMaxMs: 49,
    wallMaxMs: 160,
    allowFrozenFrames: false,
  },
  'space-game-open': {
    inpMaxMs: 49,
    worstFrameMaxMs: 49,
    wallMaxMs: 160,
    allowFrozenFrames: false,
  },
  'space-game-back': {
    inpMaxMs: 32,
    worstFrameMaxMs: 40,
    wallMaxMs: 80,
    allowFrozenFrames: false,
  },
  'game-action': {
    inpMaxMs: 40,
    worstFrameMaxMs: 49,
    wallMaxMs: 120,
    allowFrozenFrames: false,
  },
  resize: {
    inpMaxMs: 40,
    worstFrameMaxMs: 49,
    wallMaxMs: 160,
    allowFrozenFrames: false,
  },
  stress: {
    inpMaxMs: 40,
    worstFrameMaxMs: 49,
    wallMaxMs: 400,
    allowFrozenFrames: false,
  },
};

const BUDGETS_4X: Readonly<Record<StepCategory, PerfBudget>> = {
  launch: {
    inpMaxMs: 100,
    worstFrameMaxMs: 180,
    wallMaxMs: 2200,
    allowFrozenFrames: true,
  },
  'tab-cold': {
    inpMaxMs: 65,
    worstFrameMaxMs: 80,
    wallMaxMs: 200,
    allowFrozenFrames: false,
  },
  'tab-warm': {
    inpMaxMs: 50,
    worstFrameMaxMs: 50,
    wallMaxMs: 120,
    allowFrozenFrames: false,
  },
  'nav-forward': {
    inpMaxMs: 65,
    worstFrameMaxMs: 80,
    wallMaxMs: 200,
    allowFrozenFrames: false,
  },
  'nav-back': {
    inpMaxMs: 50,
    worstFrameMaxMs: 50,
    wallMaxMs: 120,
    allowFrozenFrames: false,
  },
  sheet: {
    inpMaxMs: 65,
    worstFrameMaxMs: 80,
    wallMaxMs: 180,
    allowFrozenFrames: false,
  },
  'space-enter': {
    inpMaxMs: 80,
    worstFrameMaxMs: 95,
    wallMaxMs: 320,
    allowFrozenFrames: false,
  },
  'space-game-open': {
    inpMaxMs: 80,
    worstFrameMaxMs: 95,
    wallMaxMs: 320,
    allowFrozenFrames: false,
  },
  'space-game-back': {
    inpMaxMs: 50,
    worstFrameMaxMs: 50,
    wallMaxMs: 120,
    allowFrozenFrames: false,
  },
  'game-action': {
    inpMaxMs: 65,
    worstFrameMaxMs: 80,
    wallMaxMs: 220,
    allowFrozenFrames: false,
  },
  resize: {
    inpMaxMs: 65,
    worstFrameMaxMs: 80,
    wallMaxMs: 320,
    allowFrozenFrames: false,
  },
  stress: {
    inpMaxMs: 65,
    worstFrameMaxMs: 80,
    wallMaxMs: 900,
    allowFrozenFrames: false,
  },
};

export function budgetFor(category: StepCategory, cpuRate: number): PerfBudget {
  return cpuRate >= 3 ? BUDGETS_4X[category] : BUDGETS_1X[category];
}

function retentionFailures({ retention, runs }: PerfReport): string[] {
  if (!retention || retention.length !== runs || runs < 1)
    return ['Missing menu retention samples'];
  const failures: string[] = [];
  for (const [index, { nodes, bytes }] of retention.entries()) {
    const label = '20 menu round trips, run ' + String(index + 1);
    if (!Number.isSafeInteger(nodes) || nodes > 512)
      failures.push(
        label + ' retained nodes: ' + String(nodes) + ' (limit 512)'
      );
    if (!Number.isSafeInteger(bytes) || bytes > 6 * 1024 * 1024)
      failures.push(
        label + ' retained heap bytes: ' + String(bytes) + ' (limit 6 MiB)'
      );
  }
  return failures;
}

export function evaluatePerfBudgets(report: PerfReport): readonly string[] {
  const failures = retentionFailures(report);
  for (const step of report.steps) {
    const budget = budgetFor(step.category, report.cpuRate);
    if (step.inpMedianMs > budget.inpMaxMs) {
      failures.push(
        `${step.id}: INP median ${String(step.inpMedianMs)}ms > ${String(budget.inpMaxMs)}ms`
      );
    }
    if (step.worstFrameMedianMs > budget.worstFrameMaxMs) {
      failures.push(
        `${step.id}: worst frame median ${String(step.worstFrameMedianMs)}ms > ${String(budget.worstFrameMaxMs)}ms`
      );
    }
    if (step.wallMedianMs > budget.wallMaxMs) {
      failures.push(
        `${step.id}: wall median ${String(step.wallMedianMs)}ms > ${String(budget.wallMaxMs)}ms`
      );
    }
    if (!budget.allowFrozenFrames && step.frozenFramesTotal > 0) {
      failures.push(
        `${step.id}: ${String(step.frozenFramesTotal)} frozen frame(s) >= 100ms`
      );
    }
  }
  return failures;
}

function pad(text: string, width: number, right = false): string {
  return right ? text.padStart(width) : text.padEnd(width);
}

export function formatReportTable(report: PerfReport): string {
  const header = [
    pad('Step', 38),
    pad('INP', 7, true),
    pad('Frame', 7, true),
    pad('Wall', 7, true),
    pad('Script', 7, true),
    pad('Style', 11, true),
    pad('Layout', 11, true),
    pad('DOM', 6, true),
    pad('Lag/Frz', 8, true),
  ].join(' ');
  const sep = '-'.repeat(header.length);
  const rows = report.steps.map((s) => {
    const budget = budgetFor(s.category, report.cpuRate);
    const over =
      s.inpMedianMs > budget.inpMaxMs ||
      s.worstFrameMedianMs > budget.worstFrameMaxMs ||
      s.wallMedianMs > budget.wallMaxMs ||
      (!budget.allowFrozenFrames && s.frozenFramesTotal > 0);
    const mark = over ? '!' : ' ';
    return [
      pad(`${mark} ${s.id}`, 38),
      pad(`${String(s.inpMedianMs)}ms`, 7, true),
      pad(`${String(s.worstFrameMedianMs)}ms`, 7, true),
      pad(`${String(s.wallMedianMs)}ms`, 7, true),
      pad(`${String(s.scriptMedianMs)}ms`, 7, true),
      pad(
        `${String(s.recalcStyleMedianMs)}ms(${String(s.recalcStyleCountMedian)})`,
        11,
        true
      ),
      pad(
        `${String(s.layoutMedianMs)}ms(${String(s.layoutCountMedian)})`,
        11,
        true
      ),
      pad(String(s.domNodesMedian), 6, true),
      pad(
        `${String(s.laggingFramesTotal)}/${String(s.frozenFramesTotal)}`,
        8,
        true
      ),
    ].join(' ');
  });
  return [
    `Performance Report (${report.dist}, ${report.viewport}, ${String(report.cpuRate)}x CPU, ${String(report.runs)} run(s))`,
    sep,
    header,
    sep,
    ...rows,
    sep,
  ].join('\n');
}

function deltaLabel(before: number, after: number): string {
  const diff = round1(after - before);
  const sign = diff > 0 ? '+' : '';
  return `${sign}${String(diff)}ms`;
}

export function formatComparisonTable(
  baseline: PerfReport,
  current: PerfReport
): string {
  const baseById = new Map(baseline.steps.map((s) => [s.id, s]));
  const header = [
    pad('Step', 36),
    pad('INP B->A', 18, true),
    pad('Frame B->A', 18, true),
    pad('Wall B->A', 18, true),
    pad('Script B->A', 16, true),
  ].join(' ');
  const sep = '-'.repeat(header.length);
  const rows: string[] = [];
  for (const step of current.steps) {
    const prev = baseById.get(step.id);
    if (prev === undefined) continue;
    rows.push(
      [
        pad(step.id, 36),
        pad(
          `${String(prev.inpMedianMs)}->${String(step.inpMedianMs)} (${deltaLabel(prev.inpMedianMs, step.inpMedianMs)})`,
          18,
          true
        ),
        pad(
          `${String(prev.worstFrameMedianMs)}->${String(step.worstFrameMedianMs)} (${deltaLabel(prev.worstFrameMedianMs, step.worstFrameMedianMs)})`,
          18,
          true
        ),
        pad(
          `${String(prev.wallMedianMs)}->${String(step.wallMedianMs)} (${deltaLabel(prev.wallMedianMs, step.wallMedianMs)})`,
          18,
          true
        ),
        pad(
          `${String(prev.scriptMedianMs)}->${String(step.scriptMedianMs)}`,
          16,
          true
        ),
      ].join(' ')
    );
  }
  return ['Before vs After Comparison', sep, header, sep, ...rows, sep].join(
    '\n'
  );
}
