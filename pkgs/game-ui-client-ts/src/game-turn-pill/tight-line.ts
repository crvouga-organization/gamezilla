import { onCleanup } from 'solid-js';

export function markTight(line: HTMLElement): void {
  line.removeAttribute('data-tight');
  line.toggleAttribute('data-tight', line.scrollHeight > line.clientHeight + 1);
}

export function createLineFit(): (line: HTMLElement) => void {
  if (typeof ResizeObserver === 'undefined') return () => undefined;
  const widths = new WeakMap<Element, number>();
  const observer = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      if (!(target instanceof HTMLElement)) continue;
      if (widths.get(target) === target.clientWidth) continue;
      widths.set(target, target.clientWidth);
      markTight(target);
    }
  });
  onCleanup(() => observer.disconnect());
  return (line) => {
    observer.disconnect();
    observer.observe(line);
  };
}
