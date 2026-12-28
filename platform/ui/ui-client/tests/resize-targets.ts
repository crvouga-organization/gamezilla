// @io-wall-ok timers
export function recordResizeTargets() {
  const original = window.ResizeObserver;
  const originalGlobal = globalThis.ResizeObserver;
  const originalFrame = window.requestAnimationFrame;
  const groups = new Map<Set<Element>, ResizeObserverCallback>();
  const frames: FrameRequestCallback[] = [];
  class RecordingObserver {
    private readonly targets = new Set<Element>();
    constructor(private readonly report: ResizeObserverCallback) {}
    observe(target: Element) {
      groups.set(this.targets, this.report);
      this.targets.add(target);
    }
    unobserve(target: Element) {
      this.targets.delete(target);
    }
    disconnect() {
      groups.delete(this.targets);
      this.targets.clear();
    }
  }
  window.ResizeObserver = RecordingObserver;
  globalThis.ResizeObserver = RecordingObserver;
  return {
    targets: () => [...groups.keys()].flatMap((group) => [...group]),
    reportHeights(heights: ReadonlyMap<Element, number>) {
      window.requestAnimationFrame = (frame) => frames.push(frame);
      for (const [targets, report] of groups) {
        const entries = [...targets].flatMap((target) => {
          const blockSize = heights.get(target);
          if (blockSize === undefined) return [];
          const size = [{ blockSize, inlineSize: 300 }];
          return [
            {
              target,
              contentRect: new DOMRect(0, 0, 300, blockSize),
              borderBoxSize: size,
              contentBoxSize: size,
              devicePixelContentBoxSize: size,
            },
          ];
        });
        if (entries.length > 0) report(entries, new ResizeObserver(report));
      }
      for (const frame of frames.splice(0)) frame(0);
    },
    restore() {
      window.ResizeObserver = original;
      globalThis.ResizeObserver = originalGlobal;
      window.requestAnimationFrame = originalFrame;
    },
  };
}
