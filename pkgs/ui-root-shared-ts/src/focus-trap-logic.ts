const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(',');

function isVisible(el: HTMLElement): boolean {
  if (el.tabIndex < 0 || el.matches(':disabled')) return false;
  if (el.closest('[inert], [hidden], [aria-hidden="true"]')) return false;
  return (
    typeof el.checkVisibility !== 'function' ||
    el.checkVisibility({ visibilityProperty: true })
  );
}

export function collectTabbable(root: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const el of root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)) {
    if (isVisible(el)) out.push(el);
  }
  return out;
}

export type TabDirection = 'forward' | 'backward';

export function nextTabStop<T extends object>(
  tabbable: readonly T[],
  current: object | null,
  direction: TabDirection
): T | null {
  const first = tabbable[0];
  const last = tabbable[tabbable.length - 1];
  if (first === undefined || last === undefined) return null;
  const index =
    current === null ? -1 : tabbable.findIndex((el) => el === current);
  if (index === -1) return direction === 'backward' ? last : first;
  if (direction === 'backward') return index === 0 ? last : null;
  return index === tabbable.length - 1 ? first : null;
}
