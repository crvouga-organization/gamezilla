import type { DiagnosticProvider } from '@pkgs/feedback-shared-ts/types';
import { dateTimeFormat } from '@pkgs/intl-format-client-ts/intl-format';

function detectTheme(window: Window): 'dark' | 'light' {
  try {
    const root = window.document.documentElement;
    if (root.classList.contains('dark')) return 'dark';
    if (root.classList.contains('light')) return 'light';
    const scheme = window
      .getComputedStyle(root)
      .getPropertyValue('color-scheme')
      .trim();
    return scheme.includes('dark') ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function detectPlatform(window: Window, installed: boolean): string {
  const origin = window.location.origin;
  const ua = window.navigator.userAgent;
  if (origin.startsWith('capacitor://')) return 'ios-capacitor';
  if (origin === 'https://localhost' && /Android/i.test(ua))
    return 'android-capacitor';
  return installed ? 'pwa' : 'web';
}

function activeScreens(document: Document): readonly string[] {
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
