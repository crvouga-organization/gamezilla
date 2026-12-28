import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import type { DiagnosticProvider } from '@product/feedback-shared/types';

function detectTheme(window: Window): 'dark' | 'light' {
  try {
    const root = window.document.documentElement;
    const scheme = window
      .getComputedStyle(root)
      .getPropertyValue('color-scheme')
      .trim();
    return scheme.includes('dark') ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function detectPlatform(
  window: Window,
  installed = isInstalled(window)
): string {
  const origin = window.location.origin;
  const ua = window.navigator.userAgent;
  if (origin.startsWith('capacitor://')) return 'ios-capacitor';
  if (origin === 'https://localhost' && /Android/i.test(ua))
    return 'android-capacitor';
  return installed ? 'pwa' : 'web';
}

export function activeScreens(document: Document): readonly string[] {
  try {
    const seen = new Set<string>();
    for (const node of document.querySelectorAll('[data-screen]')) {
      const name = node.getAttribute('data-screen')?.trim();
      if (name) seen.add(name);
      if (seen.size >= 8) break;
    }
    return [...seen];
  } catch {
    return [];
  }
}

function isInstalled(window: Window): boolean {
  try {
    return window.matchMedia('(display-mode: standalone)').matches;
  } catch {
    return false;
  }
}

function safeTimeZone(): string {
  try {
    return dateTimeFormat(undefined).resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
}

export function browserDetails(
  window: Window,
  build: string
): DiagnosticProvider[] {
  return [
    {
      name: 'device',
      collect: () => {
        const installed = isInstalled(window);
        return {
          agent: window.navigator.userAgent,
          platform: detectPlatform(window, installed),
          theme: detectTheme(window),
          width: window.innerWidth,
          height: window.innerHeight,
          pixelRatio: window.devicePixelRatio,
          language: window.navigator.language,
          languages: window.navigator.languages,
          timeZone: safeTimeZone(),
          touch: window.navigator.maxTouchPoints > 0,
          online: window.navigator.onLine,
          installed,
        };
      },
    },
    {
      name: 'app',
      collect: () => ({
        version: build,
        origin: window.location.origin,
        path: window.location.pathname,
        screens: activeScreens(window.document),
      }),
    },
  ];
}
