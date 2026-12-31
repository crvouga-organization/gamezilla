import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { trace } from '@opentelemetry/api';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base';
import { present } from '@platform/assert-shared/present';
import { createInMemoryPage } from '@platform/browser-shared/in-memory-page-lifecycle';
import type { BrowserTelemetry } from '@platform/observability-client/browser';
import { createBrowserTelemetry } from '@platform/observability-client/browser';
import {
  installMainThreadStallWatch,
  STALL_PROBE_MS,
  STALL_THRESHOLD_MS,
  webLongTasks,
} from '@platform/observability-client/main-thread-stall';
import { ATTR } from '@platform/observability-shared/attributes';

const START_MS = 1_700_000_000_000;

const exporter = new InMemorySpanExporter();
const telemetry: { runtime?: BrowserTelemetry } = {};

beforeAll(() => {
  telemetry.runtime = createBrowserTelemetry({
    serviceName: 'main-thread-stall',
    serviceVersion: '1',
    environment: 'test',
    buildSha: 'abc',
    registerGlobal: true,
    exporter,
    instrumentFetch: false,
  });
});

afterEach(() => exporter.reset());

afterAll(async () => {
  await present(telemetry.runtime, 'browser telemetry').shutdown();
  trace.disable();
});

function page() {
  const state = { nowMs: START_MS };
  let probe: (() => void) | null = null;
  const tab = createInMemoryPage();
  const remove = installMainThreadStallWatch({
    now: () => state.nowMs,
    timers: {
      setInterval(fn, ms) {
        expect(ms).toBe(STALL_PROBE_MS);
        probe = fn;
        return fn;
      },
      clearInterval() {
        probe = null;
      },
    },
    page: tab.page,
  });
  return {
    remove,
    watching: () => probe !== null,
    probeAfter(ms: number) {
      state.nowMs += ms;
      probe?.();
    },
    show(visibility: 'visible' | 'hidden') {
      tab.setHidden(visibility === 'hidden');
    },
    elapse(ms: number) {
      state.nowMs += ms;
    },
  };
}

async function stalls() {
  await present(telemetry.runtime, 'browser telemetry').forceFlush();
  return exporter
    .getFinishedSpans()
    .filter((span) => span.name === 'main_thread.stall')
    .map((span) => ({
      startMs: span.startTime[0] * 1000 + Math.round(span.startTime[1] / 1e6),
      heldMs: span.attributes[ATTR.APP_MAIN_THREAD_STALL_MS],
    }));
}

test('a probe kept waiting half a second is one stall span covering the wait', async () => {
  const watched = page();
  watched.probeAfter(STALL_PROBE_MS);
  watched.probeAfter(STALL_PROBE_MS + 520);
  watched.probeAfter(STALL_PROBE_MS);

  expect(await stalls()).toEqual([
    { startMs: START_MS + 2 * STALL_PROBE_MS, heldMs: 520 },
  ]);
  watched.remove();
});

test('a probe that is only a little late is not a stall', async () => {
  const watched = page();
  watched.probeAfter(STALL_PROBE_MS + STALL_THRESHOLD_MS - 1);
  watched.probeAfter(STALL_PROBE_MS);

  expect(await stalls()).toEqual([]);
  watched.remove();
});

test('a hidden page is not watched, and time spent hidden is not a stall', async () => {
  const watched = page();
  watched.show('hidden');
  expect(watched.watching()).toBe(false);
  watched.elapse(60_000);
  watched.show('visible');
  expect(watched.watching()).toBe(true);
  watched.probeAfter(STALL_PROBE_MS);

  expect(await stalls()).toEqual([]);
  watched.remove();
  expect(watched.watching()).toBe(false);
});

type Report = ConstructorParameters<typeof PerformanceObserver>[0];

function observerOf(supported: readonly string[]) {
  const reports = new Set<Report>();
  class ReportedEntries {
    static readonly supportedEntryTypes = supported;
    constructor(private readonly report: Report) {}
    observe(options: PerformanceObserverInit) {
      expect(options).toEqual({ type: 'longtask' });
      reports.add(this.report);
    }
    disconnect() {
      reports.delete(this.report);
    }
  }
  const Observer: typeof PerformanceObserver = Object.assign(ReportedEntries);
  const hold = (startTime: number, duration: number) => {
    for (const report of reports)
      Reflect.apply(report, undefined, [
        { getEntries: () => [{ startTime, duration }] },
      ]);
  };
  return { Observer, hold };
}

test('a browser that reports long tasks is watched without waking the page', async () => {
  const { Observer, hold } = observerOf(['longtask']);
  let timers = 0;
  const tab = createInMemoryPage();
  const remove = installMainThreadStallWatch({
    now: () => START_MS,
    timers: {
      setInterval: () => {
        timers += 1;
      },
      clearInterval: () => undefined,
    },
    page: tab.page,
    longTasks: webLongTasks(START_MS, Observer),
  });

  hold(200, STALL_THRESHOLD_MS - 1);
  hold(500, 520);
  tab.setHidden(true);
  hold(2_000, 900);
  tab.setHidden(false);
  hold(4_000, 300);
  remove();
  hold(6_000, 300);

  expect(await stalls()).toEqual([
    { startMs: START_MS + 500, heldMs: 520 },
    { startMs: START_MS + 4_000, heldMs: 300 },
  ]);
  expect(timers).toBe(0);
});

test('a browser with no long task report is probed instead', () => {
  const { Observer } = observerOf(['paint']);

  expect(webLongTasks(START_MS, Observer)).toBeUndefined();
});
