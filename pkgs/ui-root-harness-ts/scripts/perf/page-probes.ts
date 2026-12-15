// @io-wall-ok clock timers dynamic
export type RecordedEventTiming = {
  readonly name: string;
  readonly startTime: number;
  readonly duration: number;
  readonly inputDelay: number;
  readonly processing: number;
  readonly presentation: number;
  readonly target: string;
};

export type RecordedLoafScript = {
  readonly invoker: string;
  readonly invokerType: string;
  readonly sourceURL: string;
  readonly sourceFunctionName: string;
  readonly duration: number;
  readonly forcedLayout: number;
};

export type RecordedLoaf = {
  readonly startTime: number;
  readonly duration: number;
  readonly blockingDuration: number;
  readonly renderMs: number;
  readonly styleAndLayoutMs: number;
  readonly scripts: readonly RecordedLoafScript[];
};

export type WindowProbeSnapshot = {
  readonly startedAt: number;
  readonly endedAt: number;
  readonly firstInputAt: number | null;
  readonly events: readonly RecordedEventTiming[];
  readonly loafs: readonly RecordedLoaf[];
  readonly rafGaps: readonly number[];
  readonly layoutShifts: number;
};

function probeNum(obj: unknown, key: string): number {
  if (typeof obj !== 'object' || obj === null) return 0;
  const val: unknown = Reflect.get(obj, key);
  return typeof val === 'number' && Number.isFinite(val) ? val : 0;
}

function probeStr(obj: unknown, key: string): string {
  if (typeof obj !== 'object' || obj === null) return '';
  const val: unknown = Reflect.get(obj, key);
  return typeof val === 'string' ? val.slice(0, 200) : '';
}

function describeProbeTarget(node: unknown): string {
  if (!(node instanceof Element)) return '';
  const testId =
    node.getAttribute('data-testid') ??
    node.closest('[data-testid]')?.getAttribute('data-testid');
  if (testId) return `[data-testid="${testId}"]`;
  const comp = node.getAttribute('data-component');
  if (comp) return `${node.tagName.toLowerCase()}[${comp}]`;
  return node.tagName.toLowerCase();
}

function attachEventTimingObserver(
  events: RecordedEventTiming[],
  unsupported: string[]
): void {
  const names = new Set([
    'click',
    'pointerdown',
    'pointerup',
    'keydown',
    'keyup',
    'input',
    'mousedown',
    'mouseup',
  ]);
  try {
    const obs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!names.has(entry.name)) continue;
        const procStart = probeNum(entry, 'processingStart') || entry.startTime;
        const procEnd = probeNum(entry, 'processingEnd') || procStart;
        events.push({
          name: entry.name,
          startTime: entry.startTime,
          duration: entry.duration,
          inputDelay: Math.max(0, procStart - entry.startTime),
          processing: Math.max(0, procEnd - procStart),
          presentation: Math.max(
            0,
            entry.duration - (procEnd - entry.startTime)
          ),
          target: describeProbeTarget(Reflect.get(entry, 'target')),
        });
      }
    });
    const init: PerformanceObserverInit & { durationThreshold?: number } = {
      type: 'event',
      durationThreshold: 16,
      buffered: true,
    };
    obs.observe(init);
  } catch {
    unsupported.push('event');
  }
}

function parseLoafScripts(rawScripts: unknown): RecordedLoafScript[] {
  if (!Array.isArray(rawScripts)) return [];
  return rawScripts
    .map((s) => ({
      invoker: probeStr(s, 'invoker'),
      invokerType: probeStr(s, 'invokerType'),
      sourceURL: probeStr(s, 'sourceURL').split('/').pop() ?? '',
      sourceFunctionName: probeStr(s, 'sourceFunctionName'),
      duration: Math.round(probeNum(s, 'duration') * 10) / 10,
      forcedLayout:
        Math.round(probeNum(s, 'forcedStyleAndLayoutDuration') * 10) / 10,
    }))
    .sort((a, b) => b.duration - a.duration)
    .slice(0, 6);
}

function attachLoafObserver(
  loafs: RecordedLoaf[],
  unsupported: string[]
): void {
  try {
    const obs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const renderStart = probeNum(entry, 'renderStart');
        const styleStart = probeNum(entry, 'styleAndLayoutStart');
        const end = entry.startTime + entry.duration;
        loafs.push({
          startTime: entry.startTime,
          duration: Math.round(entry.duration * 10) / 10,
          blockingDuration:
            Math.round(probeNum(entry, 'blockingDuration') * 10) / 10,
          renderMs:
            renderStart > 0 ? Math.round((end - renderStart) * 10) / 10 : 0,
          styleAndLayoutMs:
            styleStart > 0 ? Math.round((end - styleStart) * 10) / 10 : 0,
          scripts: parseLoafScripts(Reflect.get(entry, 'scripts')),
        });
      }
    });
    obs.observe({ type: 'long-animation-frame', buffered: true });
  } catch {
    unsupported.push('long-animation-frame');
  }
}

function attachLayoutShiftObserver(
  onShift: (delta: number) => void,
  unsupported: string[]
): void {
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (Reflect.get(entry, 'hadRecentInput') === true) continue;
        onShift(probeNum(entry, 'value'));
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {
    unsupported.push('layout-shift');
  }
}

function nextAnimationFrame(): Promise<number> {
  return new Promise((resolve) => {
    requestAnimationFrame((now) => resolve(now));
  });
}

async function waitAnimationFrames(frames: number): Promise<number> {
  for (let i = 0; i < frames; i++) {
    await nextAnimationFrame();
  }
  return performance.now();
}

function createFrameGapSampler(): {
  start: (startedAt: number) => void;
  stop: () => number[];
  snapshot: () => number[];
} {
  let token = 0;
  let lastRaf = 0;
  let gaps: number[] = [];

  const sampleLoop = async (runToken: number): Promise<void> => {
    for (let frame = 0; frame < 3600; frame++) {
      const now = await nextAnimationFrame();
      if (token !== runToken) return;
      if (lastRaf > 0) gaps.push(Math.round((now - lastRaf) * 10) / 10);
      lastRaf = now;
    }
  };

  return {
    start(startedAt: number): void {
      token++;
      gaps = [];
      lastRaf = startedAt;
      void sampleLoop(token);
    },
    stop(): number[] {
      token++;
      return [...gaps];
    },
    snapshot(): number[] {
      return [...gaps];
    },
  };
}

function createFirstInputTracker(): {
  readonly arm: () => void;
  readonly disarm: () => void;
  readonly firstInputAt: () => number | null;
} {
  let active = false;
  let firstAt: number | null = null;
  const noteInput = (): void => {
    if (active && firstAt === null) firstAt = performance.now();
  };
  document.addEventListener('click', noteInput, true);
  document.addEventListener('keydown', noteInput, true);
  return {
    arm(): void {
      firstAt = null;
      active = true;
    },
    disarm(): void {
      active = false;
    },
    firstInputAt(): number | null {
      return firstAt;
    },
  };
}

function installPerfProbe(): void {
  const events: RecordedEventTiming[] = [];
  const loafs: RecordedLoaf[] = [];
  const unsupported: string[] = [];
  let layoutShifts = 0;

  attachEventTimingObserver(events, unsupported);
  attachLoafObserver(loafs, unsupported);
  attachLayoutShiftObserver((delta) => {
    layoutShifts += delta;
  }, unsupported);

  const sampler = createFrameGapSampler();
  const input = createFirstInputTracker();
  let winStart = 0;
  let winEventOffset = 0;
  let winLoafOffset = 0;
  let winShiftStart = 0;

  Reflect.set(globalThis, '__perfProbe', {
    beginWindow(): number {
      winStart = performance.now();
      winEventOffset = events.length;
      winLoafOffset = loafs.length;
      winShiftStart = layoutShifts;
      input.arm();
      sampler.start(winStart);
      return winStart;
    },
    markPainted(): Promise<number> {
      return waitAnimationFrames(1);
    },
    endWindow(): WindowProbeSnapshot {
      input.disarm();
      return {
        startedAt: winStart,
        endedAt: performance.now(),
        firstInputAt: input.firstInputAt(),
        events: events.slice(winEventOffset),
        loafs: loafs.slice(winLoafOffset),
        rafGaps: sampler.stop(),
        layoutShifts:
          Math.round((layoutShifts - winShiftStart) * 10000) / 10000,
      };
    },
    readAll(): WindowProbeSnapshot {
      return {
        startedAt: 0,
        endedAt: performance.now(),
        firstInputAt: null,
        events: [...events],
        loafs: [...loafs],
        rafGaps: sampler.snapshot(),
        layoutShifts: Math.round(layoutShifts * 10000) / 10000,
      };
    },
    waitPainted(frames = 2): Promise<number> {
      return waitAnimationFrames(frames);
    },
  });
}

const PROBE_BUNDLE = [
  probeNum,
  probeStr,
  describeProbeTarget,
  attachEventTimingObserver,
  parseLoafScripts,
  attachLoafObserver,
  attachLayoutShiftObserver,
  nextAnimationFrame,
  waitAnimationFrames,
  createFrameGapSampler,
  createFirstInputTracker,
  installPerfProbe,
];

export function perfProbeInitScript(): string {
  const body = PROBE_BUNDLE.map((fn) => fn.toString()).join('\n');
  return `(() => {\n${body}\ninstallPerfProbe();\n})()`;
}
