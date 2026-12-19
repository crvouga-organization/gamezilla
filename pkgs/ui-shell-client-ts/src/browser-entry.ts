// @io-wall-ok storage
import '@pkgs/ui-root-client-ts/fonts';
import '@pkgs/ui-root-client-ts/application.css';

export {
  registerUiAgentTools,
  renderApplication,
} from '@pkgs/ui-root-client-ts/render-application';
export { AfterReveal, type AfterRevealProps } from './opening';

import { COLOR_PALETTES } from '@pkgs/ui-root-shared-ts/color-palette';
import {
  DOCUMENT_THEME_ATTRIBUTE,
  THEME_PREFERENCE_STORAGE_KEY,
  THEME_PREFERENCE_VALUE_ATTR,
} from '@pkgs/ui-root-shared-ts/document-palette';

type SystemBarsPort = (
  scheme: 'light' | 'dark',
  background: string,
  preference?: 'light' | 'dark' | 'system'
) => void;
const active = new WeakMap<Element, MutationObserver>();

function readThemePreference(): 'light' | 'dark' | 'system' {
  try {
    const raw: unknown = JSON.parse(
      localStorage.getItem(THEME_PREFERENCE_STORAGE_KEY) ?? 'null'
    );
    if (typeof raw === 'object' && raw !== null) {
      const value: unknown = Reflect.get(raw, THEME_PREFERENCE_VALUE_ATTR);
      if (value === 'light' || value === 'dark' || value === 'system') {
        return value;
      }
    }
  } catch {
    return 'system';
  }
  return 'system';
}

function syncSystemBarsWithTheme(applySystemBars: SystemBarsPort): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const apply = () => {
    const scheme =
      root.getAttribute(DOCUMENT_THEME_ATTRIBUTE) === 'light'
        ? 'light'
        : 'dark';
    applySystemBars(
      scheme,
      COLOR_PALETTES[scheme].background,
      readThemePreference()
    );
  };
  apply();
  if (typeof MutationObserver !== 'undefined') {
    active.get(root)?.disconnect();
    const observer = new MutationObserver(apply);
    active.set(root, observer);
    observer.observe(root, {
      attributes: true,
      attributeFilter: [DOCUMENT_THEME_ATTRIBUTE, 'data-theme-preference'],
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

export function createBrowserScript() {
  return document.createElement('script');
}
