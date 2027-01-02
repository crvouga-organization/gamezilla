import { createSteadyEffect } from '@platform/clock-client/steady';
import { type Accessor, createSignal, untrack } from 'solid-js';

const MAX_ANCESTOR_DEPTH = 256;

function hasHiddenStyle(node: Element): boolean {
  if (
    node instanceof HTMLElement &&
    (node.style.display === 'none' || node.style.visibility === 'hidden')
  )
    return true;
  if (typeof getComputedStyle !== 'function') return false;
  const style = getComputedStyle(node);
  return style.display === 'none' || style.visibility === 'hidden';
}

function isNodeHidden(node: Element): boolean {
  if (
    node.hasAttribute('hidden') ||
    node.getAttribute('aria-hidden') === 'true' ||
    node.hasAttribute('inert')
  )
    return true;
  return hasHiddenStyle(node);
}

export function isElementVisible(element: HTMLElement | undefined): boolean {
  if (!element?.isConnected) return false;
  let node: Element | null = element;
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH; depth += 1) {
    if (node === null) return true;
    if (isNodeHidden(node)) return false;
    node = node.parentElement;
  }
  return true;
}

function observeVisibility(refresh: () => void): () => void {
  const observer =
    typeof document !== 'undefined' && typeof MutationObserver !== 'undefined'
      ? new MutationObserver(refresh)
      : undefined;
  observer?.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['hidden', 'aria-hidden', 'inert', 'style', 'class'],
  });
  const hasWindow = typeof window !== 'undefined';
  if (hasWindow) window.addEventListener('resize', refresh);
  return () => {
    observer?.disconnect();
    if (hasWindow) window.removeEventListener('resize', refresh);
  };
}

export function useElementVisible(
  element: Accessor<HTMLElement | undefined>,
  enabled: Accessor<boolean>
): {
  readonly visible: Accessor<boolean>;
  readonly isVisibleNow: () => boolean;
} {
  const [visible, setVisible] = createSignal(false);
  const isVisibleNow = (): boolean => isElementVisible(untrack(element));
  createSteadyEffect(
    () => (enabled() ? element() : undefined),
    (target) => {
      if (!target) {
        setVisible(false);
        return undefined;
      }
      const refresh = () => setVisible(isElementVisible(target));
      refresh();
      return observeVisibility(refresh);
    },
    { equals: (before, after) => before === after }
  );
  return { visible, isVisibleNow };
}
