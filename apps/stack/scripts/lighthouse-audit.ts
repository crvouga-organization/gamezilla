// @io-wall-ok filesystem process environment
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { findChrome } from '@platform/ui-testing-bun-webview-server/test-browser';
import { liveScreenPaths } from '../src/live-screen-paths';
import { startDistServer } from './lighthouse-dist-server';
import {
  type AuditRun,
  auditRuns,
  layoutShiftFailures,
} from './lighthouse-layout-shift';
import { routeShiftFailures } from './lighthouse-route-shift';

const CATEGORIES = [
  'performance',
  'accessibility',
  'best-practices',
  'seo',
] as const;

const FLOOR = 90;
const RECORDING_ATTEMPTS = 3;

type LighthouseReport = {
  readonly runtimeError?: {
    readonly code?: string;
    readonly message?: string;
  } | null;
  readonly categories?: Readonly<
    Record<string, { readonly score?: number | null }>
  >;
  readonly audits?: Readonly<Record<string, LighthouseAudit>>;
};

type LighthouseAudit = {
  readonly title?: string;
  readonly score?: number | null;
  readonly scoreDisplayMode?: string;
  readonly errorMessage?: string;
  readonly numericValue?: number;
  readonly numericUnit?: string;
  readonly displayValue?: string;
  readonly details?: {
    readonly overallSavingsMs?: number;
    readonly items?: readonly (LighthouseItem &
      Readonly<Record<string, unknown>>)[];
  };
};

type LighthouseItem = {
  readonly url?: string;
  readonly statusCode?: number;
  readonly transferSize?: number;
  readonly networkRequestTime?: number;
  readonly networkEndTime?: number;
  readonly total?: number;
  readonly scripting?: number;
  readonly scriptParseCompile?: number;
  readonly duration?: number;
  readonly startTime?: number;
  readonly group?: string;
  readonly groupLabel?: string;
  readonly wastedBytes?: number;
  readonly description?: string;
  readonly sourceLocation?: { readonly url?: string; readonly line?: number };
};

const METRIC_AUDITS = [
  'first-contentful-paint',
  'largest-contentful-paint',
  'total-blocking-time',
  'cumulative-layout-shift',
  'speed-index',
  'interactive',
] as const;

const DIAGNOSTIC_LIMIT = 12;
const REQUEST_LIMIT = 150;
const COST_LIMIT = 10;
const BUSY_WINDOW_MS = 1_000;

type Audits = Readonly<Record<string, LighthouseAudit>>;

function shortUrl(url: string | undefined): string {
  if (url === undefined || !URL.canParse(url)) return url ?? 'unknown';
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`.slice(0, 90);
}

function requestLine(item: LighthouseItem): string {
  const start = Math.round(item.networkRequestTime ?? 0);
  const end = Math.round(item.networkEndTime ?? 0);
  return `request ${String(item.statusCode)} ${shortUrl(item.url)} ${String(item.transferSize)} B at ${String(start)}-${String(end)} ms`;
}

function isHashedScript(item: LighthouseItem): boolean {
  return (
    item.statusCode === 200 && /^\/assets\/[^/]+\.js$/.test(shortUrl(item.url))
  );
}

function scriptLine(item: LighthouseItem): string {
  return `script ${shortUrl(item.url)} ${String(item.transferSize)} B`;
}

function taskLine(item: LighthouseItem): string {
  return `long-task ${shortUrl(item.url)} ${String(Math.round(item.duration ?? 0))} ms at ${String(Math.round(item.startTime ?? 0))} ms`;
}

function mainThreadLine(item: LighthouseItem): string {
  return `main-thread ${item.groupLabel ?? item.group ?? 'task'} ${String(Math.round(item.duration ?? 0))} ms at ${String(Math.round(item.startTime ?? 0))} ms`;
}

function mainThreadLines(audits: Audits): readonly string[] {
  return [...(audits['main-thread-tasks']?.details?.items ?? [])]
    .sort((a, b) => (b.duration ?? 0) - (a.duration ?? 0))
    .slice(0, COST_LIMIT * 2)
    .map(mainThreadLine);
}

function busyLines(audits: Audits): readonly string[] {
  const busy = new Map<number, number>();
  for (const task of audits['main-thread-tasks']?.details?.items ?? []) {
    const start = task.startTime ?? 0;
    if (start < 0) continue;
    const window = Math.floor(start / BUSY_WINDOW_MS);
    busy.set(window, (busy.get(window) ?? 0) + (task.duration ?? 0));
  }
  return [...busy]
    .sort(([a], [b]) => a - b)
    .map(
      ([window, ms]) =>
        `busy ${String(window)}-${String(window + 1)} s ${String(Math.round(ms))} ms`
    );
}

function consoleLines(audits: Audits): readonly string[] {
  return (audits['errors-in-console']?.details?.items ?? [])
    .slice(0, COST_LIMIT)
    .map(
      (item) =>
        `console ${shortUrl(item.sourceLocation?.url)}:${String(item.sourceLocation?.line ?? 0)} ${(item.description ?? '').slice(0, 160)}`
    );
}

function recordLines(audits: Audits, id: string): readonly string[] {
  const record = audits[id]?.details?.items?.[0] ?? {};
  return Object.entries(record)
    .filter(([, value]) => typeof value === 'number')
    .map(([key, value]) => `${id} ${key} ${String(Math.round(Number(value)))}`);
}

function requestLines(audits: Audits): readonly string[] {
  const requests = audits['network-requests']?.details?.items ?? [];
  const scripts = requests.filter(isHashedScript);
  const scriptBytes = scripts.reduce(
    (total, item) => total + (item.transferSize ?? 0),
    0
  );
  return [
    `requests ${String(requests.length)} of which ${String(scripts.length)} hashed scripts totalling ${String(scriptBytes)} B`,
    ...[...scripts]
      .sort((a, b) => (b.transferSize ?? 0) - (a.transferSize ?? 0))
      .slice(0, COST_LIMIT)
      .map(scriptLine),
    ...requests
      .filter((item) => !isHashedScript(item))
      .slice(0, REQUEST_LIMIT)
      .map(requestLine),
  ];
}

function costLines(
  audits: Audits,
  id: string,
  field: 'total' | 'wastedBytes'
): readonly string[] {
  return (audits[id]?.details?.items ?? [])
    .slice(0, COST_LIMIT)
    .map(
      (item) =>
        `${id} ${shortUrl(item.url)} ${String(Math.round(item[field] ?? 0))}`
    );
}

function erroredAudits(report: LighthouseReport): readonly string[] {
  return Object.entries(report.audits ?? {})
    .filter(([, audit]) => audit.scoreDisplayMode === 'error')
    .map(([id, audit]) => `${id}: ${audit.errorMessage ?? 'no message'}`);
}

function runtimeErrorSuffix(report: LighthouseReport): string {
  const error = report.runtimeError;
  const audits = erroredAudits(report);
  const reasons = [
    ...(error === undefined || error === null
      ? []
      : [`${error.code ?? 'RUNTIME_ERROR'}: ${error.message ?? 'no message'}`]),
    ...audits,
  ];
  return reasons.length === 0 ? '' : ` (${reasons.join('; ')})`;
}

type Category = (typeof CATEGORIES)[number];

export function categoryScores(
  report: LighthouseReport
): Record<Category, number> {
  const scoreOf = (category: Category): number => {
    const score = report.categories?.[category]?.score;
    if (typeof score !== 'number')
      throw new Error(
        `Lighthouse report has no ${category} score${runtimeErrorSuffix(report)}`
      );
    return Math.round(score * 100);
  };
  return {
    performance: scoreOf('performance'),
    accessibility: scoreOf('accessibility'),
    'best-practices': scoreOf('best-practices'),
    seo: scoreOf('seo'),
  };
}

export function consoleErrorFailures(
  audited: readonly {
    readonly name: string;
    readonly report: LighthouseReport;
  }[]
): readonly string[] {
  return audited.flatMap(({ name, report }) => {
    const audit = report.audits?.['errors-in-console'];
    const items = audit?.details?.items ?? [];
    if (items.length > 0) {
      return items.map(
        (item) =>
          `${name} logged browser console error: ${shortUrl(item.sourceLocation?.url)}:${String(item.sourceLocation?.line ?? 0)} ${(item.description ?? '').slice(0, 160)}`
      );
    }
    return audit?.score === 0 ? [`${name} failed errors-in-console audit`] : [];
  });
}

export function lighthouseFailures(
  scores: Readonly<Record<string, number>>,
  floor = FLOOR
): readonly string[] {
  return CATEGORIES.filter((category) => (scores[category] ?? 0) < floor).map(
    (category) =>
      `${category} ${String(scores[category])} is below ${String(floor)}`
  );
}

function metricLine(id: string, audit: LighthouseAudit): string {
  return `${id} ${audit.displayValue ?? String(audit.numericValue)}`;
}

function failingAuditLine([id, audit]: readonly [
  string,
  LighthouseAudit,
]): string {
  const savings = audit.details?.overallSavingsMs;
  const saved =
    savings === undefined ? '' : ` saves ${String(Math.round(savings))} ms`;
  return `${id} ${audit.displayValue ?? ''}${saved}`.trimEnd();
}

function isSlowAudit([id, audit]: readonly [string, LighthouseAudit]): boolean {
  return (
    !METRIC_AUDITS.some((metric) => metric === id) &&
    typeof audit.score === 'number' &&
    audit.score < 0.9 &&
    audit.displayValue !== undefined
  );
}

export function performanceDiagnostics(
  report: LighthouseReport
): readonly string[] {
  const audits = report.audits ?? {};
  const metrics = METRIC_AUDITS.flatMap((id) => {
    const audit = audits[id];
    return audit === undefined ? [] : [metricLine(id, audit)];
  });
  const slow = Object.entries(audits)
    .filter(isSlowAudit)
    .slice(0, DIAGNOSTIC_LIMIT)
    .map(failingAuditLine);
  return [
    ...metrics,
    ...slow,
    ...costLines(audits, 'bootup-time', 'total'),
    ...costLines(audits, 'unused-javascript', 'wastedBytes'),
    ...(audits['long-tasks']?.details?.items ?? [])
      .slice(0, COST_LIMIT)
      .map(taskLine),
    ...recordLines(audits, 'metrics'),
    ...recordLines(audits, 'diagnostics'),
    ...mainThreadLines(audits),
    ...busyLines(audits),
    ...consoleLines(audits),
    ...requestLines(audits),
  ];
}

function chromePath(): string {
  const explicit = process.env['BUN_CHROME_PATH'];
  if (explicit !== undefined && explicit !== '') return explicit;
  const found = findChrome();
  if (found !== null) return found;
  const testing = process.env['CHROME_FOR_TESTING'];
  if (testing !== undefined && testing !== '') return testing;
  throw new Error(
    'Lighthouse needs Chrome. Set BUN_CHROME_PATH or install chrome-for-testing.'
  );
}

const FORM_FACTOR = {
  mobile: ['--preset=perf', '--form-factor=mobile', '--screenEmulation.mobile'],
  desktop: ['--preset=desktop'],
} as const satisfies Record<AuditRun['form'], readonly string[]>;

export async function recordAudit(
  record: () => Promise<number | null>,
  reportedError: () => string | undefined
): Promise<void> {
  for (let attempt = 1; attempt <= RECORDING_ATTEMPTS; attempt += 1) {
    const code = await record();
    if (code === 0) return;
    if (attempt === RECORDING_ATTEMPTS || reportedError() !== 'NO_NAVSTART')
      throw new Error(`lighthouse exited ${String(code)}`);
  }
}

function reportedRuntimeError(out: string): string | undefined {
  if (!existsSync(out)) return undefined;
  return parseLighthouseReport(JSON.parse(readFileSync(out, 'utf8')))
    .runtimeError?.code;
}

async function runLighthouse(
  url: string,
  form: AuditRun['form'],
  out: string
): Promise<void> {
  const chrome = chromePath();
  const args = [
    url,
    '--quiet',
    '--chrome-flags=--headless=new --no-sandbox --disable-gpu',
    `--output-path=${out}`,
    '--output=json',
    '--only-categories=performance,accessibility,best-practices,seo',
    ...FORM_FACTOR[form],
  ];
  const record = (): Promise<number | null> => {
    rmSync(out, { force: true });
    return new Promise((exited, reject) => {
      const child = spawn('bunx', ['lighthouse@13.7.0', ...args], {
        stdio: 'inherit',
        env: { ...process.env, CHROME_PATH: chrome },
      });
      child.on('error', reject);
      child.on('exit', exited);
    });
  };
  await recordAudit(record, () => reportedRuntimeError(out));
}

function isTable(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isLighthouseReport(value: unknown): value is LighthouseReport {
  if (!isTable(value)) return false;
  const { runtimeError, categories, audits } = value;
  return (
    (runtimeError === undefined ||
      runtimeError === null ||
      isTable(runtimeError)) &&
    (categories === undefined || isTable(categories)) &&
    (audits === undefined || isTable(audits))
  );
}

function parseLighthouseReport(parsed: unknown): LighthouseReport {
  if (!isLighthouseReport(parsed))
    throw new Error('Lighthouse wrote a report that is not a JSON object');
  return parsed;
}

export async function auditDist(dist: string): Promise<{
  readonly scores: Record<(typeof CATEGORIES)[number], number>;
  readonly failures: readonly string[];
  readonly diagnostics: readonly string[];
}> {
  const site = await startDistServer(dist);
  let shifted: readonly string[] = [];
  const audited: {
    readonly name: string;
    readonly report: LighthouseReport;
  }[] = [];
  try {
    for (const run of auditRuns()) {
      const out = join(dist, run.file);
      await runLighthouse(new URL(run.path, site.url).href, run.form, out);
      audited.push({
        name: run.name,
        report: parseLighthouseReport(JSON.parse(readFileSync(out, 'utf8'))),
      });
    }
    process.env['BUN_CHROME_PATH'] = chromePath();
    shifted = await routeShiftFailures(site.url, await liveScreenPaths());
  } finally {
    await site.close();
  }
  const scored = audited[0]?.report ?? {};
  const diagnostics = performanceDiagnostics(scored);
  process.stdout.write(`${diagnostics.join('\n')}\n`);
  const scores = categoryScores(scored);
  return {
    scores,
    failures: [
      ...lighthouseFailures(scores),
      ...layoutShiftFailures(audited),
      ...consoleErrorFailures(audited),
      ...shifted,
    ],
    diagnostics,
  };
}

import { readdirSync, realpathSync } from 'node:fs';
type Use = { t: number; ticks: Map<number, number>; mains: Map<number, [number, number]>; faults: Map<number, [number, number]> };
const named = new Map<number, string>();
const seen: Use[] = [];
const text = (path: string): string | null => { try { return readFileSync(path, 'utf8'); } catch { return null; } };
function look(): void {
  const ticks = new Map<number, number>(); const mains = new Map<number, [number, number]>(); const faults = new Map<number, [number, number]>();
  for (const entry of readdirSync('/proc')) {
    const pid = Number(entry); if (!(pid > 0)) continue;
    const stat = text(`/proc/${pid}/stat`); if (stat === null) continue;
    const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    ticks.set(pid, Number(rest[11]) + Number(rest[12]));
    if (!named.has(pid) || named.get(pid) === 'chrome:zygote') {
      const line = (text(`/proc/${pid}/cmdline`) ?? '').split('\0').join(' ');
      const kind = /--type=([\w-]+)/.exec(line)?.[1];
      named.set(pid, kind ? `chrome:${kind}` : /chrome/.test(line) ? 'chrome' : line.length === 0 ? `[${stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')'))}]` : line.replace(/\/\S*\//g, '').slice(0, 44).trim());
    }
    if (named.get(pid) === 'chrome:renderer') { const [cpu, wait] = (text(`/proc/${pid}/schedstat`) ?? '0 0').split(' ').map(Number); mains.set(pid, [cpu! / 1e6, wait! / 1e6]); const own = text(`/proc/${pid}/task/${pid}/stat`) ?? ''; faults.set(pid, [Number(own.slice(own.lastIndexOf(')') + 2).split(' ')[9] ?? 0), Number(rest[9])]); }
  }
  seen.push({ t: performance.now(), ticks, mains, faults });
}
function tellUse(run: number): void {
  const last = seen.at(-1)!; const page = [...last.mains.keys(), ...seen.flatMap((u) => [...u.mains.keys()])].map((pid) => [pid, Math.max(...seen.map((u) => u.mains.get(pid)?.[0] ?? 0))] as const).sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1;
  const first = seen.findIndex((u) => (u.mains.get(page)?.[0] ?? 0) > 0); if (first < 0) { process.stdout.write(`TRIAL use ${run}: no page seen\n`); return; }
  const start = seen[first]!.t;
  for (let from = 0; from < 6000; from += 500) {
    const a = seen.findLast((u) => u.t <= start + from), b = seen.findLast((u) => u.t <= start + from + 500); if (!a || !b || a === b) continue;
    const by = new Map<string, number>(); for (const [pid, n] of b.ticks) { const ms = (n - (a.ticks.get(pid) ?? n)) * 10; if (ms > 0) { const name = pid === page ? 'this page' : named.get(pid) ?? '?'; by.set(name, (by.get(name) ?? 0) + ms); } }
    const [ca, wa] = a.mains.get(page) ?? [0, 0], [cb, wb] = b.mains.get(page) ?? [0, 0];
    const [fa, ga] = a.faults.get(page) ?? [0, 0], [fb, gb] = b.faults.get(page) ?? [0, 0];
    process.stdout.write(`TRIAL use ${run} at ${from}: read from disk main ${fb - fa} all ${gb - ga} | main thread ran ${(cb - ca).toFixed(0)} waited ${(wb - wa).toFixed(0)} of ${(b.t - a.t).toFixed(0)} | ${[...by].sort((x, y) => y[1] - x[1]).slice(0, 7).map(([k, ms]) => `${k} ${(ms / (b.t - a.t)).toFixed(2)}`).join(', ')}\n`);
  }
}
if (import.meta.main) {
  const looking = setInterval(look, 50); looking.unref();
  process.stdout.write(`TRIAL limit ${/Max nice priority\s+(\S+)/.exec(text('/proc/self/limits') ?? '')?.[1]} cpu ${/model name\s*: (.*)/.exec(text('/proc/cpuinfo') ?? '')?.[1]}\n`);
  const dist = resolve(import.meta.dirname, '../dist');
  const site = await startDistServer(dist);
  const browser = realpathSync(chromePath()); const folder = resolve(browser, '..');
  process.stdout.write(`TRIAL browser ${browser}\n`);
  if (false) { const from = performance.now(); let size = 0; for (const name of readdirSync(folder, { recursive: true, withFileTypes: true })) if (name.isFile()) size += readFileSync(join(name.parentPath, name.name)).length; process.stdout.write(`TRIAL read ${(size / 1e6).toFixed(0)} MB of ${folder} in ${(performance.now() - from).toFixed(0)} ms\n`); }
  for (let run = 1; run <= 3; run += 1) {
    const out = join(dist, `trial-${String(run)}.json`);
    seen.length = 0;
    await runLighthouse(new URL('/', site.url).href, 'mobile', out);
    const report = JSON.parse(readFileSync(out, 'utf8'));
    const n = (id: string) => Math.round(report.audits[id]?.numericValue ?? -1);
    const long = (report.audits['main-thread-tasks']?.details?.items ?? [])
      .filter((task: { duration: number }) => task.duration > 50)
      .map((task: { startTime: number; duration: number }) => `${Math.round(task.startTime)}:${Math.round(task.duration)}`)
      .join(' ');
    process.stdout.write(`TRIAL run ${run}: speed ${report.environment.benchmarkIndex}, score ${Math.round(report.categories.performance.score * 100)}, FCP ${n('first-contentful-paint')}, LCP ${n('largest-contentful-paint')}, SI ${n('speed-index')}, TBT ${n('total-blocking-time')}, TTI ${n('interactive')}; long ${long}\n`);
    tellUse(run);
  }
  await site.close();
}
