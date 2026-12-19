// @io-wall-ok storage
import type { Timers } from '@pkgs/clock-shared-ts/types';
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

declare global {
  interface Window {
    adsbygoogle?: { push(options: Record<string, unknown>): unknown };
  }
}

export type RewardBreakOptions = {
  readonly type: 'reward';
  readonly name: string;
  readonly beforeReward: (show: () => void) => void;
  readonly adViewed: () => void;
  readonly adDismissed: () => void;
  readonly adBreakDone: () => void;
};

function adBreak(options: Record<string, unknown>): void {
  (window.adsbygoogle ??= []).push(options);
}

function initializeH5Ads(client: string, timers: Timers): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const tag = document.createElement('script');
    tag.async = true;
    tag.crossOrigin = 'anonymous';
    tag.src =
      'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' +
      client;
    tag.dataset['adClient'] = client;
    const timeout = timers.setTimeout(
      () => reject(new Error('Ads unavailable')),
      15_000
    );
    tag.onerror = () => {
      timers.clearTimeout(timeout);
      reject(new Error('Ads unavailable'));
    };
    adBreak({
      preloadAdBreaks: 'on',
      sound: 'off',
      onReady: () => {
        timers.clearTimeout(timeout);
        resolve();
      },
    });
    document.head.append(tag);
  });
}

export function requestReward(
  place: (options: RewardBreakOptions) => void
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let completed = false;
    place({
      type: 'reward',
      name: 'matched-games',
      beforeReward: (show: () => void) => show(),
      adViewed: () => {
        completed = true;
      },
      adDismissed: () => {
        completed = false;
      },
      adBreakDone: () =>
        completed ? resolve() : reject(new Error('Ad incomplete')),
    });
  });
}

export function createWebH5RewardAd(timers: Timers): {
  readonly platform: 'web';
  readonly play: (client: string) => Promise<void>;
} {
  let ready: Promise<void> | undefined;
  return {
    platform: 'web',
    async play(client: string): Promise<void> {
      if (!/^ca-pub-\d{16}$/.test(client)) throw new Error('Invalid publisher');
      await (ready ??= initializeH5Ads(client, timers).catch((error) => {
        ready = undefined;
        throw error;
      }));
      return requestReward(adBreak);
    },
  };
}
