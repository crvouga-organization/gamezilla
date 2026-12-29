import {
  describeLongFrame,
  FROZEN_FRAME_MS,
  frameMonitorScript,
  isLongFrame,
  LAGGING_FRAME_MS,
  type LongFrame,
  MAIN_THREAD_FRAME_BINDING,
  READ_FRAME_MONITOR_SCRIPT,
} from './chrome-frame-monitor';

type FrameSummary = {
  readonly lagging: number;
  readonly frozen: number;
  readonly worstMs: number;
  readonly worstUrl: string | null;
};

import { readdirSync, readFileSync } from 'node:fs';
type Run = { t: number; cpu: number; wait: number };
const runs = new Map<number, Run[]>();
const names = new Map<number, string>();
const uses: { t: number; ticks: Map<number, number> }[] = [];
const read = (path: string): string | null => { try { return readFileSync(path, 'utf8'); } catch { return null; } };
const wallNow = () => performance.timeOrigin + performance.now();
function lookAtAll(): void {
  const ticks = new Map<number, number>(); const t = wallNow();
  for (const entry of readdirSync('/proc')) {
    const pid = Number(entry); if (!(pid > 0)) continue;
    const stat = read(`/proc/${pid}/stat`); if (stat === null) continue;
    const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    ticks.set(pid, Number(rest[11]) + Number(rest[12]));
    if (!names.has(pid)) {
      const line = (read(`/proc/${pid}/cmdline`) ?? '').split('\0').join(' ');
      const kind = /--type=([\w-]+)/.exec(line)?.[1]; const util = /--utility-sub-type=([\w.]+)/.exec(line)?.[1];
      names.set(pid, kind ? `chrome:${kind}${util ? ':' + util.split('.').at(-1) : ''}` : /chrome/.test(line) ? 'chrome' : line.length === 0 ? `[${stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')'))}]` : line.replace(/\/\S*\//g, '').slice(0, 60).trim());
      if (kind === 'renderer') runs.set(pid, []);
    }
  }
  uses.push({ t, ticks }); if (uses.length > 80) uses.shift();
}
function lookAtPages(): void {
  for (const [pid, list] of runs) {
    const line = read(`/proc/${pid}/schedstat`); if (line === null) { runs.delete(pid); continue; }
    const [cpu, wait] = line.split(' ').map(Number); list.push({ t: wallNow(), cpu: cpu! / 1e6, wait: wait! / 1e6 }); if (list.length > 700) list.shift();
  }
}
lookAtAll(); setInterval(lookAtAll, 100).unref(); setInterval(lookAtPages, 10).unref();
function tellFrame(frame: LongFrame & { absoluteMs?: number }): void {
  const from = frame.absoluteMs ?? 0, to = from + frame.durationMs;
  setTimeout(() => {
    const pages = [...runs].map(([pid, list]) => { const a = list.findLast((r) => r.t <= from), b = list.find((r) => r.t >= to); return a && b ? { pid, wall: b.t - a.t, cpu: b.cpu - a.cpu, wait: b.wait - a.wait } : null; }).filter((p) => p !== null).sort((x, y) => y.cpu + y.wait - x.cpu - x.wait);
    const a = uses.findLast((u) => u.t <= from), b = uses.find((u) => u.t >= to); const others: string[] = []; let all = 0;
    if (a && b) { const byName = new Map<string, number>(); for (const [pid, ticks] of b.ticks) { const ms = (ticks - (a.ticks.get(pid) ?? (names.get(pid) ? ticks : 0))) * 10; if (ms > 0) { all += ms; const name = pid === pages[0]?.pid ? 'this page' : names.get(pid) ?? '?'; byName.set(name, (byName.get(name) ?? 0) + ms); } } for (const [name, ms] of [...byName].sort((x, y) => y[1] - x[1]).slice(0, 9)) others.push(`${name} ${ms}`); }
    const p = pages[0];
    console.log(`[cpu] ${Math.round(frame.durationMs)} ms at ${frame.atMs} blocking ${frame.blockingMs} render ${frame.renderMs} ${URL.parse(frame.url)?.pathname.slice(0, 12)} | main thread of ${p ? `${p.wall.toFixed(0)} ms: ran ${p.cpu.toFixed(0)}, waited for a core ${p.wait.toFixed(0)}, slept ${(p.wall - p.cpu - p.wait).toFixed(0)}` : 'unknown'} | all in ${a && b ? (b.t - a.t).toFixed(0) : '?'} ms: ${all} ms: ${others.join(', ')}`);
  }, 260).unref();
}

export type FrameWatch = {
  readonly problems: () => readonly string[];
  readonly summary: () => FrameSummary;
  readonly settle: () => Promise<void>;
};

export type FrameWatchedView = Pick<EventTarget, 'addEventListener'> & {
  readonly url: string;
  readonly evaluate: (script: string) => Promise<unknown>;
  readonly cdp: (
    method: string,
    params?: Record<string, unknown>
  ) => Promise<unknown>;
};

export class MainThreadFreezeError extends Error {
  override readonly name = 'MainThreadFreezeError';

  constructor(problems: readonly string[]) {
    super(
      [
        `The main thread froze: a frame blocked it for ${String(FROZEN_FRAME_MS)} ms or more`,
        ...problems,
      ].join('\n')
    );
  }
}

export function isMainThreadFreezeError(error: unknown): error is Error {
  return error instanceof Error && error.name === 'MainThreadFreezeError';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function originOf(url: string): string | null {
  return URL.parse(url)?.origin ?? null;
}

function parsedJson(text: unknown): unknown {
  if (typeof text !== 'string') return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function bindingPayload(event: Event): unknown {
  const data: unknown = event instanceof MessageEvent ? event.data : null;
  if (!isRecord(data)) return undefined;
  return data['name'] === MAIN_THREAD_FRAME_BINDING
    ? data['payload']
    : undefined;
}

function waitedToFirstPaint(frame: LongFrame): boolean {
  return frame.endedBeforeFirstPaint && frame.blockingMs === 0;
}

function createFrameTally(appOrigin: string) {
  const problems: string[] = [];
  let lagging = 0;
  let frozen = 0;
  let worst: LongFrame | null = null;
  return {
    seen(payload: unknown): void {
      const frame = parsedJson(payload);
      if (!isLongFrame(frame)) {
        problems.push(`  not measured: unreadable frame ${String(payload)}`);
        return;
      }
      if (originOf(frame.url) !== appOrigin) return;
      if (frame.durationMs < LAGGING_FRAME_MS) return;
      if (frame.durationMs >= 70) tellFrame(frame);
      lagging++;
      if (worst === null || frame.durationMs > worst.durationMs) worst = frame;
      if (frame.durationMs < FROZEN_FRAME_MS) return;
      if (waitedToFirstPaint(frame)) return;
      frozen++;
      problems.push(describeLongFrame(frame));
    },
    unmeasured(reason: string): void {
      problems.push(`  not measured: ${reason}`);
    },
    problems: (): readonly string[] => [...problems],
    summary: (): FrameSummary => ({
      lagging,
      frozen,
      worstMs: worst?.durationMs ?? 0,
      worstUrl: worst?.url ?? null,
    }),
  };
}

function describeFrameSummary(summary: FrameSummary): string {
  return `main thread: worst frame ${String(summary.worstMs)} ms${summary.worstUrl === null ? '' : ` on ${summary.worstUrl}`}; ${String(summary.lagging)} lagging (>= ${String(LAGGING_FRAME_MS)} ms), ${String(summary.frozen)} frozen (>= ${String(FROZEN_FRAME_MS)} ms)`;
}

export async function watchChromeFrames(
  view: FrameWatchedView,
  appOrigin: string,
  report: (message: string) => void = () => undefined
): Promise<FrameWatch> {
  const tally = createFrameTally(appOrigin);
  view.addEventListener('Runtime.bindingCalled', (event) => {
    const payload = bindingPayload(event);
    if (payload !== undefined) tally.seen(payload);
  });
  await view.cdp('Page.enable');
  await view.cdp('Runtime.enable');
  await view.cdp('Runtime.addBinding', { name: MAIN_THREAD_FRAME_BINDING });
  await view.cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: frameMonitorScript(),
  });
  let settled = false;
  return {
    problems: tally.problems,
    summary: tally.summary,
    settle: async () => {
      if (settled) return;
      settled = true;
      if (originOf(view.url) === appOrigin) {
        const type = await view
          .evaluate(READ_FRAME_MONITOR_SCRIPT)
          .catch(() => 'unreadable');
        if (type === null)
          tally.unmeasured(`${view.url} has no main-thread frame monitor`);
        else if (type === '')
          tally.unmeasured(
            `${view.url} reports neither long animation frames nor long tasks`
          );
      }
      report(describeFrameSummary(tally.summary()));
    },
  };
}

export function throwFrameProblems(watch: FrameWatch | undefined): void {
  const problems = watch?.problems() ?? [];
  if (problems.length > 0) throw new MainThreadFreezeError(problems);
}
