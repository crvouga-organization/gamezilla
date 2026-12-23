// @io-wall-ok timers
import type {
  LayoutShiftViolation,
  LayoutStabilityReading,
} from '@pkgs/layout-stability-shared-ts/layout-stability';
import type { Frame } from '@playwright/test';

const ENTRIES_LIMIT_MS = 300;

type FrameShift = { readonly value: number; readonly atMs: number };

function isObserverCtor(
  value: unknown
): value is new (
  cb: PerformanceObserverCallback
) => PerformanceObserver {
  return typeof value === 'function' && 'supportedEntryTypes' in value;
}

async function shiftsInside(
  element: Element,
  limitMs: number
): Promise<readonly FrameShift[] | null> {
  const inside: unknown =
    element instanceof HTMLIFrameElement ? element.contentWindow : null;
  if (typeof inside !== 'object' || inside === null) return null;
  const observerOf: unknown = Reflect.get(inside, 'PerformanceObserver');
  if (!isObserverCtor(observerOf)) return null;
  const shifts: FrameShift[] = [];
  const observer = new observerOf((list) => {
    for (const entry of list.getEntries()) {
      const value = Number(Reflect.get(entry, 'value'));
      shifts.push({ value, atMs: entry.startTime });
    }
  });
  observer.observe({ type: 'layout-shift', buffered: true });
  await new Promise((done) => setTimeout(done, limitMs));
  observer.disconnect();
  return shifts;
}

function violationOf(url: string, shift: FrameShift): LayoutShiftViolation {
  return {
    ...shift,
    url,
    state: 'inside a frame that runs no scripts',
    trigger: null,
    sources: [],
  };
}

export async function readScriptlessFrame(
  frame: Frame
): Promise<LayoutStabilityReading | null> {
  if (frame.parentFrame() === null) return null;
  const element = await frame.frameElement();
  const sandbox = await element.getAttribute('sandbox');
  if (sandbox === null || /(?:^|\s)allow-scripts(?:\s|$)/.test(sandbox))
    return null;
  const url = frame.url();
  const shifts = await element.evaluate(shiftsInside, ENTRIES_LIMIT_MS);
  if (shifts === null)
    return { status: 'unmeasured', documentId: url, reason: 'unreachable' };
  return {
    status: 'measured',
    documentId: url,
    cumulative: shifts.reduce((sum, shift) => sum + shift.value, 0),
    shifts: shifts.length,
    violations: shifts.map((shift) => violationOf(url, shift)),
  };
}
