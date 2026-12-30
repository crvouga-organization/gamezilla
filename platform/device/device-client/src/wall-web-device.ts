// @io-wall-ok dynamic

import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import type { ClipboardPort } from '@platform/device-shared/clipboard';
import type { HapticsPort } from '@platform/device-shared/haptics';
import {
  createVibrationHaptics,
  noopHaptics,
} from '@platform/device-shared/haptics';
import { createMotionPreference } from '@platform/device-shared/motion-preference';
import type { NetworkStatePort } from '@platform/device-shared/network-state';
import { createWebAppLifecycle } from '@platform/device-shared/web-app-lifecycle';
import { createWebNetworkStatePort } from '@platform/device-shared/web-network-state';
import type { WindowFocusPort } from '@platform/device-shared/window-focus';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { wallWebMotionPreference } from './wall-web-motion-preference';

type BrowserGlobals = {
  navigator?: BrowserNavigator | undefined;
  window?: BrowserWindow | undefined;
};

type BrowserShareData = {
  readonly title?: string | undefined;
  readonly text?: string | undefined;
  readonly url?: string | undefined;
};

type BrowserNavigator = {
  onLine?: boolean;
  connection?: { type?: string };
  userAgent?: string;
  vibrate?: (pattern: number | readonly number[]) => boolean;
  clipboard?: { writeText(text: string): Promise<void> };
  share?: (data: BrowserShareData) => Promise<void>;
  standalone?: boolean;
};

type BrowserWindow = {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
};

function isObjectValue(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function isBooleanValue(value: unknown): boolean {
  return typeof value === 'boolean';
}

function isStringValue(value: unknown): boolean {
  return typeof value === 'string';
}

function isFunctionValue(value: unknown): boolean {
  return typeof value === 'function';
}

function optionalMember(
  target: object,
  key: string,
  check: (value: unknown) => boolean
): boolean {
  const member: unknown = Reflect.get(target, key);
  return member === undefined || check(member);
}

function requiredMember(
  target: object,
  key: string,
  check: (value: unknown) => boolean
): boolean {
  return check(Reflect.get(target, key));
}

function isConnectionValue(value: unknown): boolean {
  return isObjectValue(value) && optionalMember(value, 'type', isStringValue);
}

function isClipboardValue(value: unknown): boolean {
  return (
    isObjectValue(value) && requiredMember(value, 'writeText', isFunctionValue)
  );
}

function isNavigatorValue(value: unknown): value is BrowserNavigator {
  return (
    isObjectValue(value) &&
    optionalMember(value, 'onLine', isBooleanValue) &&
    optionalMember(value, 'connection', isConnectionValue) &&
    optionalMember(value, 'userAgent', isStringValue) &&
    optionalMember(value, 'vibrate', isFunctionValue) &&
    optionalMember(value, 'clipboard', isClipboardValue) &&
    optionalMember(value, 'share', isFunctionValue) &&
    optionalMember(value, 'standalone', isBooleanValue)
  );
}

function isWindowValue(value: unknown): value is BrowserWindow {
  return (
    isObjectValue(value) &&
    requiredMember(value, 'addEventListener', isFunctionValue) &&
    requiredMember(value, 'removeEventListener', isFunctionValue)
  );
}

function readGlobal<T>(
  key: string,
  isType: (value: unknown) => value is T
): T | undefined {
  const value: unknown = Reflect.get(globalThis, key);
  return isType(value) ? value : undefined;
}

function browser(): BrowserGlobals {
  return {
    navigator: readGlobal('navigator', isNavigatorValue),
    window: readGlobal('window', isWindowValue),
  };
}

export function isOpenInSafariTab(): boolean {
  return browser().navigator?.standalone === false;
}

export function wallWebHaptics(): HapticsPort {
  const nav = browser().navigator;
  const vibrate = nav?.vibrate;
  if (nav === undefined || typeof vibrate !== 'function') return noopHaptics();
  return createVibrationHaptics({
    vibrate: (pattern) => {
      try {
        return vibrate.call(nav, pattern);
      } catch {
        return false;
      }
    },
  });
}

export function wallWebNetworkStatePort(): NetworkStatePort {
  const nav = browser().navigator ?? {};
  const win = browser().window;
  if (win === undefined) {
    throw new Error('wallWebNetworkStatePort: window is not available');
  }
  return createWebNetworkStatePort({ navigator: nav, events: win });
}

export function wallWebAppLifecycle(): AppLifecycle {
  const win = browser().window;
  if (win === undefined) {
    throw new Error('wallWebAppLifecycle: window not available');
  }
  return createWebAppLifecycle({
    page: webPageLifecycle(),
    window: {
      navigator: browser().navigator,
      addEventListener: win.addEventListener.bind(win),
    },
  });
}

export function wallWebWindowFocus(): WindowFocusPort {
  const win = browser().window;
  if (win === undefined) {
    throw new Error('wallWebWindowFocus: window not available');
  }
  return {
    subscribe(onChange) {
      const left = (): void => onChange(false);
      const returned = (): void => onChange(true);
      win.addEventListener('blur', left);
      win.addEventListener('focus', returned);
      return () => {
        win.removeEventListener('blur', left);
        win.removeEventListener('focus', returned);
      };
    },
  };
}

export function wallWebClipboard(): ClipboardPort {
  return {
    writeText: (text) => {
      const clipboard = browser().navigator?.clipboard;
      if (clipboard === undefined) {
        return Promise.reject(new Error('clipboard unavailable'));
      }
      return clipboard.writeText(text);
    },
  };
}

export function wallWebUserAgent(): string | null {
  const agent = browser().navigator?.userAgent;
  return typeof agent === 'string' && agent.trim().length > 0
    ? agent.trim()
    : null;
}

type WebShareLinkDetails = {
  readonly title?: string | undefined;
  readonly text?: string | undefined;
};

export type WebShareLink = (
  path: string,
  details?: WebShareLinkDetails
) => Promise<void>;

export function wallWebShareLink(
  origin: () => string
): WebShareLink | undefined {
  const nav = browser().navigator;
  const share = nav?.share;
  if (nav === undefined || typeof share !== 'function') return undefined;
  return async (path, details) => {
    const base = origin();
    const url = base.length > 0 ? new URL(path, base).href : path;
    try {
      await share.call(nav, {
        url,
        ...(details?.title ? { title: details.title } : {}),
        ...(details?.text ? { text: details.text } : {}),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      throw error;
    }
  };
}

export function controllableWebMotionPreference() {
  const source = wallWebMotionPreference();
  const preference = createMotionPreference(source.reduced());
  source.subscribe(preference.setReduced);
  return preference;
}
