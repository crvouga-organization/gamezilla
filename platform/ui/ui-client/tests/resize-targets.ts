export function recordResizeTargets() {
  const original = window.ResizeObserver;
  const originalGlobal = globalThis.ResizeObserver;
  const groups = new Set<Set<Element>>();
  class RecordingObserver {
    private readonly targets = new Set<Element>();
    observe(target: Element) {
      groups.add(this.targets);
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
    targets: () => [...groups].flatMap((group) => [...group]),
    restore() {
      window.ResizeObserver = original;
      globalThis.ResizeObserver = originalGlobal;
    },
  };
}
