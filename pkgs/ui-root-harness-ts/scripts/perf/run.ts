// @io-wall-ok filesystem process environment
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { executablePath } from '../../storybook/renderer';
import { startPerfDistServer } from './dist-server';
import type { MeasureContext, StepSample } from './measure-step';
import { perfProbeInitScript } from './page-probes';
import { runFullPerformanceJourney } from './scenarios';
import {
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
  readonly tracePattern: RegExp | null;
  readonly jsonOut: string | null;
  readonly comparePath: string | null;
  readonly enforceBudget: boolean;
  readonly verboseLoafs: boolean;
};

function parseArgs(argv: readonly string[]): CliOptions {
  let runs = 3;
  let cpuRate = 4;
  let viewport: 'phone' | 'desktop' = 'phone';
  let dist: 'web' | 'standalone' = 'web';
  let assetDelayMs = 0;
  let tracePattern: RegExp | null = null;
  let jsonOut: string | null = null;
  let comparePath: string | null = null;
  let enforceBudget = false;
  let verboseLoafs = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--runs' && next !== undefined) {
      runs = Math.max(1, Number(next));
      i++;
    } else if (arg === '--cpu' && next !== undefined) {
      cpuRate = Math.max(1, Number(next));
      i++;
    } else if (arg === '--viewport' && (next === 'phone' || next === 'desktop')) {
      viewport = next;
      i++;
    } else if (arg === '--dist' && (next === 'web' || next === 'standalone')) {
      dist = next;
      i++;
    } else if (arg === '--asset-delay' && next !== undefined) {
      assetDelayMs = Math.max(0, Number(next));
      i++;
    } else if (arg === '--trace' && next !== undefined) {
      tracePattern = new RegExp(next, 'i');
      i++;
    } else if (arg === '--json' && next !== undefined) {
      jsonOut = next;
      i++;
    } else if (arg === '--compare' && next !== undefined) {
      comparePath = next;
      i++;
    } else if (arg === '--budget') {
      enforceBudget = true;
    } else if (arg === '--loafs') {
      verboseLoafs = true;
    }
  }
  return {
    runs,
    cpuRate,
    viewport,
    dist,
    assetDelayMs,
    tracePattern,
    jsonOut,
    comparePath,
    enforceBudget,
    verboseLoafs,
  };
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
          .map(([k, v]) => `${k}=${String(v)}ms`)
          .join(', ')}\n`
      );
      if (task.selfTime.length > 0) {
        process.stdout.write(
          `    CPU self: ${task.selfTime
            .slice(0, 8)
            .map(([k, v]) => `${k}=${String(v)}ms`)
            .join(', ')}\n`
        );
      }
    }
  }
}

async function runSinglePass(
  url: string,
  options: CliOptions
): Promise<readonly StepSample[]> {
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
    await runFullPerformanceJourney(ctx, url);
    await context.close();
    return ctx.samples;
  } finally {
    await browser.close();
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const server = await startPerfDistServer(distDirFor(options.dist), {
    assetDelayMs: options.assetDelayMs,
  });
  const allRuns: (readonly StepSample[])[] = [];
  try {
    for (let run = 0; run < options.runs; run++) {
      process.stderr.write(
        `[perf] run ${String(run + 1)}/${String(options.runs)} (${options.dist}, ${options.viewport}, ${String(options.cpuRate)}x CPU)...\n`
      );
      const samples = await runSinglePass(server.url, options);
      allRuns.push(samples);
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
  };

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
    const baseline = JSON.parse(
      readFileSync(resolve(options.comparePath), 'utf8')
    ) as PerfReport;
    process.stdout.write(`\n${formatComparisonTable(baseline, report)}\n`);
  }

  const failures = evaluatePerfBudgets(report);
  if (failures.length > 0) {
    process.stdout.write(
      `\nBudget violations (${String(failures.length)}):\n${failures.map((f) => `  - ${f}`).join('\n')}\n`
    );
    if (options.enforceBudget) process.exit(1);
  } else {
    process.stdout.write('\nAll performance budgets PASSED!\n');
  }
}

if (import.meta.main) {
  await main();
}
