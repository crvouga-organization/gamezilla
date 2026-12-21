// @io-wall-ok filesystem process clock
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { executablePath } from '../../storybook/renderer';
import { startPerfDistServer } from './dist-server';
import type { MeasureContext, StepSample } from './measure-step';
import { perfProbeInitScript } from './page-probes';
import { runFullPerformanceJourney } from './scenarios';
import {
  type AggregatedStep,
  aggregateRuns,
  evaluatePerfBudgets,
  formatComparisonTable,
  formatReportTable,
  type PerfReport,
} from './stats';

type CliOptions = {
  readonly runs: number;
  readonly cpuRate: number;
  readonly viewport: 'phone' | 'desktop';
  readonly dist: 'web' | 'standalone';
  readonly assetDelayMs: number;
  readonly tracePattern: string | null;
  readonly jsonOut: string | null;
  readonly comparePath: string | null;
  readonly enforceBudget: boolean;
  readonly verboseLoafs: boolean;
};

type MutableCliOptions = {
  runs: number;
  cpuRate: number;
  viewport: 'phone' | 'desktop';
  dist: 'web' | 'standalone';
  assetDelayMs: number;
  tracePattern: string | null;
  jsonOut: string | null;
  comparePath: string | null;
  enforceBudget: boolean;
  verboseLoafs: boolean;
};

type ValueFlagHandler = (out: MutableCliOptions, next: string) => void;

const VALUE_FLAGS: Readonly<Record<string, ValueFlagHandler>> = {
  '--runs': (out, next) => {
    out.runs = Math.max(1, Number(next));
  },
  '--cpu': (out, next) => {
    out.cpuRate = Math.max(1, Number(next));
  },
  '--viewport': (out, next) => {
    if (next === 'phone' || next === 'desktop') out.viewport = next;
  },
  '--dist': (out, next) => {
    if (next === 'web' || next === 'standalone') out.dist = next;
  },
  '--asset-delay': (out, next) => {
    out.assetDelayMs = Math.max(0, Number(next));
  },
  '--trace': (out, next) => {
    out.tracePattern = next;
  },
  '--json': (out, next) => {
    out.jsonOut = next;
  },
  '--compare': (out, next) => {
    out.comparePath = next;
  },
};

const BOOL_FLAGS: Readonly<Record<string, (out: MutableCliOptions) => void>> = {
  '--budget': (out) => {
    out.enforceBudget = true;
  },
  '--loafs': (out) => {
    out.verboseLoafs = true;
  },
};

function parseArgs(argv: readonly string[]): CliOptions {
  const out: MutableCliOptions = {
    runs: 3,
    cpuRate: 4,
    viewport: 'phone',
    dist: 'web',
    assetDelayMs: 0,
    tracePattern: null,
    jsonOut: null,
    comparePath: null,
    enforceBudget: false,
    verboseLoafs: false,
  };
  let skipNext = false;
  for (let i = 0; i < argv.length; i++) {
    if (skipNext) {
      skipNext = false;
      continue;
    }
    const arg = argv[i];
    if (arg === undefined) continue;
    const valueHandler = VALUE_FLAGS[arg];
    const next = argv[i + 1];
    if (valueHandler !== undefined && next !== undefined) {
      valueHandler(out, next);
      skipNext = true;
      continue;
    }
    BOOL_FLAGS[arg]?.(out);
  }
  return out;
}

function distDirFor(dist: 'web' | 'standalone'): string {
  const repoRoot = resolve(import.meta.dirname, '../../../..');
  return join(
    repoRoot,
    dist === 'web' ? 'apps/product-ts/dist' : 'apps/product-client-ts/dist'
  );
}

function viewportSize(viewport: 'phone' | 'desktop') {
  return viewport === 'desktop'
    ? { width: 1440, height: 900 }
    : { width: 390, height: 844 };
}

function printLoafBreakdown(report: PerfReport): void {
  const slow = report.steps.filter((s) => s.worstLoaf !== null);
  if (slow.length === 0) return;
  process.stdout.write('\nTop Long Animation Frames (LoAF attribution):\n');
  for (const step of slow) {
    const loaf = step.worstLoaf;
    if (loaf === null) continue;
    process.stdout.write(
      `  ${step.id}: ${String(loaf.duration)}ms (block ${String(loaf.blockingDuration)}ms, render ${String(loaf.renderMs)}ms, style+layout ${String(loaf.styleAndLayoutMs)}ms)\n`
    );
    for (const script of loaf.scripts.slice(0, 4)) {
      const fn = script.sourceFunctionName || '(anon)';
      const fl =
        script.forcedLayout > 0
          ? `, forcedLayout=${String(script.forcedLayout)}ms`
          : '';
      process.stdout.write(
        `    - ${String(script.duration)}ms${fl} | ${script.invokerType} ${script.invoker} -> ${fn} (${script.sourceURL})\n`
      );
    }
  }
}

function printTraces(allRuns: readonly (readonly StepSample[])[]): void {
  const lastRun = allRuns.at(-1) ?? [];
  for (const sample of lastRun) {
    if (sample.traceTasks === undefined || sample.traceTasks.length === 0)
      continue;
    process.stdout.write(`\nCDP Trace breakdown for ${sample.id}:\n`);
    for (const task of sample.traceTasks.slice(0, 5)) {
      process.stdout.write(
        `  Task wall=${String(task.wallMs)}ms thread=${String(task.threadMs)}ms\n`
      );
      process.stdout.write(
        `    Events: ${task.events
          .slice(0, 8)
          .map(([k, v]: readonly [string, number]) => `${k}=${String(v)}ms`)
          .join(', ')}\n`
      );
      if (task.selfTime.length > 0) {
        process.stdout.write(
          `    CPU self: ${task.selfTime
            .slice(0, 8)
            .map(([k, v]: readonly [string, number]) => `${k}=${String(v)}ms`)
            .join(', ')}\n`
        );
      }
    }
  }
}

async function runSinglePass(url: string, options: CliOptions) {
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    const context = await browser.newContext({
      viewport: viewportSize(options.viewport),
      deviceScaleFactor: 1,
      serviceWorkers: 'block',
    });
    const page = await context.newPage();
    await page.addInitScript(perfProbeInitScript());
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    if (options.cpuRate > 1) {
      await cdp.send('Emulation.setCPUThrottlingRate', {
        rate: options.cpuRate,
      });
    }
    const ctx: MeasureContext = {
      page,
      cdp,
      tracePattern: options.tracePattern,
      samples: [],
    };
    const retention = await runFullPerformanceJourney(ctx, url);
    await context.close();
    return { samples: ctx.samples, retention };
  } finally {
    await browser.close();
  }
}

function isPerfReport(value: unknown): value is PerfReport {
  if (typeof value !== 'object' || value === null) return false;
  const steps: unknown = Reflect.get(value, 'steps');
  return (
    typeof Reflect.get(value, 'timestamp') === 'string' &&
    typeof Reflect.get(value, 'cpuRate') === 'number' &&
    Array.isArray(steps) &&
    steps.every(
      (entry: unknown): entry is AggregatedStep =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof Reflect.get(entry, 'id') === 'string'
    )
  );
}

function readBaselineReport(filePath: string): PerfReport {
  const parsed: unknown = JSON.parse(readFileSync(resolve(filePath), 'utf8'));
  if (!isPerfReport(parsed)) {
    throw new Error(`Invalid perf baseline JSON at ${filePath}`);
  }
  return parsed;
}

function emitReportOutputs(
  report: PerfReport,
  allRuns: readonly (readonly StepSample[])[],
  options: CliOptions
): void {
  process.stdout.write(`${formatReportTable(report)}\n`);
  if (options.verboseLoafs || options.tracePattern !== null) {
    printLoafBreakdown(report);
  }
  printTraces(allRuns);
  if (options.jsonOut !== null) {
    const outPath = resolve(options.jsonOut);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    process.stderr.write(`[perf] wrote report to ${outPath}\n`);
  }
  if (options.comparePath !== null) {
    const baseline = readBaselineReport(options.comparePath);
    process.stdout.write(`\n${formatComparisonTable(baseline, report)}\n`);
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const server = await startPerfDistServer(distDirFor(options.dist), {
    assetDelayMs: options.assetDelayMs,
  });
  const allRuns: (readonly StepSample[])[] = [];
  const retention = [];
  try {
    for (let run = 0; run < options.runs; run++) {
      process.stderr.write(
        `[perf] run ${String(run + 1)}/${String(options.runs)} (${options.dist}, ${options.viewport}, ${String(options.cpuRate)}x CPU)...\n`
      );
      const pass = await runSinglePass(server.url, options);
      allRuns.push(pass.samples);
      retention.push(pass.retention);
    }
  } finally {
    await server.close();
  }
  const report: PerfReport = {
    timestamp: new Date().toISOString(),
    cpuRate: options.cpuRate,
    viewport: options.viewport,
    dist: options.dist,
    runs: options.runs,
    steps: aggregateRuns(allRuns),
    retention,
  };
  emitReportOutputs(report, allRuns, options);
  const failures = evaluatePerfBudgets(report);
  if (failures.length > 0) {
    process.stdout.write(
      `\nBudget violations (${String(failures.length)}):\n${failures.map((f) => `  - ${f}`).join('\n')}\n`
    );
    if (options.enforceBudget) process.exit(1);
    return;
  }
  process.stdout.write('\nAll performance budgets PASSED!\n');
}

if (import.meta.main) {
  await main();
}
