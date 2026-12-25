import { settleBeforePaint } from '@platform/ui-client/observe-element-resize';
import { onCleanup } from 'solid-js';

function needsTight(line: HTMLElement): boolean {
  const normal = line.hasAttribute('data-tight')
    ? (line.querySelector<HTMLElement>('[data-turn-pill-line="measure"]') ??
      line)
    : line;
  return normal.scrollHeight > normal.clientHeight + 1;
}

export function markTight(line: HTMLElement): void {
  line.toggleAttribute('data-tight', needsTight(line));
}

function lineWidthOf(target: HTMLElement, entry?: ResizeObserverEntry): number {
  if (entry)
    return Math.round(
      entry.borderBoxSize[0]?.inlineSize ?? entry.contentRect.width
    );
  const measured = Math.round(target.getBoundingClientRect().width);
  return measured > 0 ? measured : target.clientWidth;
}

function createLineObserver(
  line: HTMLElement,
  measure: (target: HTMLElement, entry?: ResizeObserverEntry) => void
): () => void {
  let active = true;
  const observer = new ResizeObserver((entries) => {
    const entry = entries.at(-1);
    if (active && entry?.target === line) measure(line, entry);
  });
  observer.observe(line);
  return () => {
    active = false;
    observer.disconnect();
  };
}

type LineFitState = {
  width: number | undefined;
  initialPass: boolean;
  readonly onInitialTight: () => void;
  readonly onTightFlip: (tight: boolean, width: number) => void;
};

function measureLine(
  state: LineFitState,
  target: HTMLElement,
  entry?: ResizeObserverEntry
): number | undefined {
  const width = lineWidthOf(target, entry);
  if (width <= 0) {
    state.width = undefined;
    state.initialPass = false;
    return undefined;
  }
  const previous = state.width;
  if (previous === width) return width;
  state.width = width;
  if (
    previous !== undefined &&
    width < previous &&
    target.hasAttribute('data-tight')
  )
    return width;
  const prePaint = entry === undefined && state.initialPass;
  state.initialPass = false;
  if (prePaint) {
    // Solid flushes all first-paint changes together after the fit readers.
    if (needsTight(target)) state.onInitialTight();
    return width;
  }
  const wasTight = target.hasAttribute('data-tight');
  const nextTight = needsTight(target);
  if (nextTight !== wasTight) state.onTightFlip(nextTight, width);
  return width;
}

export type FitLine = (
  line: HTMLElement,
  seededWidth: number | undefined,
  onInitialTight: () => void
) => void;

export function createLineFit(
  onTightFlip: (tight: boolean, width: number) => void
): FitLine {
  if (typeof ResizeObserver === 'undefined') return () => undefined;
  let cancelSettle: (() => void) | undefined;
  let stopObserve: (() => void) | undefined;
  const disconnect = (): void => {
    cancelSettle?.();
    cancelSettle = undefined;
    stopObserve?.();
    stopObserve = undefined;
  };
  onCleanup(disconnect);
  return (line, seededWidth, onInitialTight) => {
    disconnect();
    const state: LineFitState = {
      width: seededWidth,
      initialPass: seededWidth === undefined,
      onInitialTight,
      onTightFlip,
    };
    const measure = (target: HTMLElement, entry?: ResizeObserverEntry) =>
      measureLine(state, target, entry);
    if (seededWidth === undefined) {
      const view = line.ownerDocument.defaultView;
      if (view !== null) {
        cancelSettle = settleBeforePaint(view, () => measure(line), {
          passes: 1,
          after: true,
        });
      }
    }
    stopObserve = createLineObserver(line, measure);
  };
}
