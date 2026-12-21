import { collectTabbable } from '@pkgs/ui-root-shared-ts/focus-trap-logic';

export function tabStops(root: HTMLElement): HTMLElement[] {
  return collectTabbable(root).filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(':disabled') &&
      !element.closest('[hidden], [aria-hidden="true"]') &&
      (typeof element.checkVisibility !== 'function' ||
        element.checkVisibility({ visibilityProperty: true }))
  );
}
