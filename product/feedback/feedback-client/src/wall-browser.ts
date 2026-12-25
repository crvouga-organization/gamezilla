import type {
  BrowserPort,
  EditCommand,
} from '@product/feedback-shared/browser';
import { copyPicture, savePicture } from '@product/ui-shell-client/evidence';

import { feedbackMedia } from './feedback-media';

const SEARCH = 'https://duckduckgo.com/?q=';

type HostWindow = Window & typeof globalThis;

type HistoryNavigation = {
  readonly canGoBack?: boolean;
  readonly canGoForward?: boolean;
};

function isHistoryNavigation(value: unknown): value is HistoryNavigation {
  return typeof value === 'object' && value !== null;
}

function historyNavigation(window: Window): HistoryNavigation | undefined {
  const navigation: unknown =
    'navigation' in window ? window.navigation : undefined;
  return isHistoryNavigation(navigation) ? navigation : undefined;
}

function clipboardOf(navigator: Navigator): Clipboard | undefined {
  return navigator.clipboard;
}

function clipboardPort(
  window: HostWindow
): Pick<BrowserPort, 'writeText' | 'readText' | 'copyImage'> {
  const { navigator } = window;
  return {
    writeText: (text) =>
      navigator.clipboard.writeText(text).then(
        () => true,
        () => false
      ),
    readText: () => {
      const clipboard = clipboardOf(navigator);
      return clipboard
        ? clipboard.readText().catch(() => null)
        : Promise.resolve(null);
    },
    copyImage: async (url) => {
      try {
        return await copyPicture(
          window,
          window.fetch(url).then((response) => response.blob()),
          feedbackMedia
        );
      } catch {
        return false;
      }
    },
  };
}

function editingPort(
  document: Document
): Pick<BrowserPort, 'edit' | 'insertText'> {
  const command = (name: string, value?: string): boolean => {
    try {
      // oxlint-disable-next-line typescript/no-deprecated
      return document.execCommand(name, false, value);
    } catch {
      return false;
    }
  };
  return {
    edit: (name: EditCommand) => command(name),
    insertText: (text) => command('insertText', text),
  };
}

function linkingPort(
  window: HostWindow
): Pick<BrowserPort, 'saveImage' | 'openInNewTab' | 'search' | 'follow'> {
  return {
    saveImage: (url) => savePicture(window, url),
    openInNewTab: (url) => void window.open(url, '_blank', 'noopener'),
    search: (words) =>
      void window.open(
        `${SEARCH}${encodeURIComponent(words)}`,
        '_blank',
        'noopener'
      ),
    follow: (link) => {
      if (link instanceof HTMLElement) link.click();
    },
  };
}

function travelPort(
  window: HostWindow
): Pick<
  BrowserPort,
  'history' | 'back' | 'forward' | 'reload' | 'print' | 'pageUrl'
> {
  const { history, location } = window;
  const navigation = historyNavigation(window);
  return {
    history: () => ({
      back: navigation?.canGoBack ?? history.length > 1,
      forward: navigation?.canGoForward ?? true,
    }),
    back: () => history.back(),
    forward: () => history.forward(),
    reload: () => location.reload(),
    print: () => window.print(),
    pageUrl: () => location.href,
  };
}

export function browserPort(window: HostWindow): BrowserPort {
  return {
    ...clipboardPort(window),
    ...editingPort(window.document),
    ...linkingPort(window),
    ...travelPort(window),
  };
}
