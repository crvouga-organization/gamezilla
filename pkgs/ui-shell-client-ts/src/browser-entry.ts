import '@pkgs/ui-root-client-ts/fonts';
import '@pkgs/ui-root-client-ts/application.css';

export { renderApplication } from './opening';

import { COLOR_PALETTES } from '@pkgs/ui-root-shared-ts/color-palette';
import { DOCUMENT_THEME_ATTRIBUTE } from '@pkgs/ui-root-shared-ts/document-palette';

type SystemBarsPort = (scheme: 'light' | 'dark', background: string) => void;
const active = new WeakMap<Element, MutationObserver>();
function syncSystemBarsWithTheme(applySystemBars: SystemBarsPort): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const apply = () => {
    const scheme =
      root.getAttribute(DOCUMENT_THEME_ATTRIBUTE) === 'light'
        ? 'light'
        : 'dark';
    applySystemBars(scheme, COLOR_PALETTES[scheme].background);
  };
  apply();
  if (typeof MutationObserver !== 'undefined') {
    active.get(root)?.disconnect();
    const observer = new MutationObserver(apply);
    active.set(root, observer);
    observer.observe(root, {
      attributes: true,
      attributeFilter: [DOCUMENT_THEME_ATTRIBUTE],
    });
  }
}

export function createMobilePlatform<Policy, Platform>(
  connect: (
    policy: Policy,
    initialize: typeof syncSystemBarsWithTheme
  ) => Promise<Platform>,
  policy: Policy
): Promise<Platform> {
  return connect(policy, syncSystemBarsWithTheme);
}
