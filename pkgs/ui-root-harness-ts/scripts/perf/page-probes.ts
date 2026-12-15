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

function installPerfProbe(): void {
  const events: RecordedEventTiming[] = [];
  const loafs: RecordedLoaf[] = [];
  let layoutShifts = 0;

  const describeTarget = (node: unknown): string => {
    if (!(node instanceof Element)) return '';
    const testId =
      node.getAttribute('data-testid') ??
      node.closest('[data-testid]')?.getAttribute('data-testid');
    if (testId) return `[data-testid="${testId}"]`;
    const comp = node.getAttribute('data-component');
    if (comp) return `${node.tagName.toLowerCase()}[${comp}]`;
    return node.tagName.toLowerCase();
  };

  const num = (obj: unknown, key: string): number => {
    if (typeof obj !== 'object' || obj === null) return 0;
    const val: unknown = Reflect.get(obj, key);
    return typeof val === 'number' && Number.isFinite(val) ? val : 0;
  };

  const str = (obj: unknown, key: string): string => {
    if (typeof obj !== 'object' || obj === null) return '';
    const val: unknown = Reflect.get(obj, key);
    return typeof val === 'string' ? val.slice(0, 200) : '';
  };

  const EVENT_NAMES = new Set([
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
    const evObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!EVENT_NAMES.has(entry.name)) continue;
        const procStart = num(entry, 'processingStart') || entry.startTime;
        const procEnd = num(entry, 'processingEnd') || procStart;
        const inputDelay = Math.max(0, procStart - entry.startTime);
        const processing = Math.max(0, procEnd - procStart);
        const presentation = Math.max(
          0,
          entry.duration - (procEnd - entry.startTime)
        );
        events.push({
          name: entry.name,
          startTime: entry.startTime,
          duration: entry.duration,
          inputDelay,
          processing,
          presentation,
          target: describeTarget(Reflect.get(entry, 'target')),
        });
      }
    });
    evObs.observe({
      type: 'event',
      durationThreshold: 16,
      buffered: true,
    } as PerformanceObserverInit);
  } catch {
    // Event Timing unsupported
  }

  try {
    const loafObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const renderStart = num(entry, 'renderStart');
        const styleStart = num(entry, 'styleAndLayoutStart');
        const end = entry.startTime + entry.duration;
        const rawScripts: unknown = Reflect.get(entry, 'scripts');
        const scripts: RecordedLoafScript[] = Array.isArray(rawScripts)
          ? rawScripts
              .map((s) => ({
                invoker: str(s, 'invoker'),
                invokerType: str(s, 'invokerType'),
                sourceURL: str(s, 'sourceURL').split('/').pop() ?? '',
                sourceFunctionName: str(s, 'sourceFunctionName'),
                duration: Math.round(num(s, 'duration') * 10) / 10,
                forcedLayout:
                  Math.round(num(s, 'forcedStyleAndLayoutDuration') * 10) / 10,
              }))
              .sort((a, b) => b.duration - a.duration)
              .slice(0, 6)
          : [];
        loafs.push({
          startTime: entry.startTime,
          duration: Math.round(entry.duration * 10) / 10,
          blockingDuration:
            Math.round(num(entry, 'blockingDuration') * 10) / 10,
          renderMs:
            renderStart > 0 ? Math.round((end - renderStart) * 10) / 10 : 0,
          styleAndLayoutMs:
            styleStart > 0 ? Math.round((end - styleStart) * 10) / 10 : 0,
          scripts,
        });
      }
    });
    loafObs.observe({ type: 'long-animation-frame', buffered: true });
  } catch {
    // LoAF unsupported
  }

  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (Reflect.get(entry, 'hadRecentInput') === true) continue;
        layoutShifts += num(entry, 'value');
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {
    // CLS unsupported
  }

  let rafActive = false;
  let rafId = 0;
  let lastRaf = 0;
  let rafGaps: number[] = [];
  let winStart = 0;
  let winFirstInputAt: number | null = null;
  let winEventOffset = 0;
  let winLoafOffset = 0;
  let winShiftStart = 0;

  const noteInput = (): void => {
    if (rafActive && winFirstInputAt === null) {
      winFirstInputAt = performance.now();
    }
  };
  document.addEventListener('click', noteInput, true);
  document.addEventListener('keydown', noteInput, true);

  const tick = (now: number): void => {
    if (!rafActive) return;
    if (lastRaf > 0) {
      rafGaps.push(Math.round((now - lastRaf) * 10) / 10);
    }
    lastRaf = now;
    rafId = requestAnimationFrame(tick);
  };

  const api = {
    beginWindow(): number {
      winStart = performance.now();
      winFirstInputAt = null;
      winEventOffset = events.length;
      winLoafOffset = loafs.length;
      winShiftStart = layoutShifts;
      rafGaps = [];
      lastRaf = winStart;
      rafActive = true;
      rafId = requestAnimationFrame(tick);
      return winStart;
    },
    markPainted(): Promise<number> {
      return new Promise((resolve) => {
        requestAnimationFrame(() => {
          resolve(performance.now());
        });
      });
    },
    endWindow(): WindowProbeSnapshot {
      rafActive = false;
      cancelAnimationFrame(rafId);
      const endedAt = performance.now();
      return {
        startedAt: winStart,
        endedAt,
        firstInputAt: winFirstInputAt,
        events: events.slice(winEventOffset),
        loafs: loafs.slice(winLoafOffset),
        rafGaps: [...rafGaps],
        layoutShifts: Math.round((layoutShifts - winShiftStart) * 10000) / 10000,
      };
    },
    readAll(): WindowProbeSnapshot {
      return {
        startedAt: 0,
        endedAt: performance.now(),
        firstInputAt: null,
        events: [...events],
        loafs: [...loafs],
        rafGaps: [...rafGaps],
        layoutShifts: Math.round(layoutShifts * 10000) / 10000,
      };
    },
    waitPainted(frames = 2): Promise<number> {
      return new Promise((resolve) => {
        let remaining = frames;
        const step = (): void => {
          remaining--;
          if (remaining <= 0) {
            resolve(performance.now());
            return;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
    },
  };

  Reflect.set(globalThis, '__perfProbe', api);
}

export function perfProbeInitScript(): string {
  return `(${installPerfProbe.toString()})()`;
}
