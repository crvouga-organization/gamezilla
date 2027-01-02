import { afterAll, afterEach, expect, spyOn, test } from 'bun:test';
import type { OpenAuthSessionResult } from '@platform/sign-in-shared/auth-client-port';
import {
  createAuthNavigationHandlers,
  createCapacitorHapticsController,
  createShareLink,
} from '../src/wall-capacitor';
import {
  createAuthSessionOpener,
  handleBackButton,
} from '../src/wall-capacitor-navigation';

const callbackUrl = 'https://www.example.test/sso-callback';
const policy = {
  callbackUrl,
  route: (url: string) =>
    url.startsWith('https://www.example.test/') ? new URL(url).pathname : null,
};
const launch =
  'https://api.example.test/api/auth/oauth/launch?callbackUrl=' +
  encodeURIComponent(callbackUrl);

test('the Capacitor launch and appUrlOpen handler routes a turn to its board', () => {
  const presented: string[] = [];
  const state = { pending: undefined, received: false };
  const { onLink } = createAuthNavigationHandlers(policy, state, {
    presentRoute: (path) => presented.push(path),
  });
  onLink({ url: 'https://elsewhere.test/board/multiplayer' });
  expect(state.received).toBe(false);
  onLink({ url: 'https://www.example.test/board/multiplayer' });
  expect(state.received).toBe(true);
  expect(presented).toEqual(['/board/multiplayer']);
});

test('native sign-in delivers the one-time response to the waiting client', async () => {
  const result = { type: 'success', url: callbackUrl + '?code=once' } as const;
  const open = createAuthSessionOpener(
    policy,
    { pending: undefined },
    {
      open: async ({ url }) => {
        expect(url).toBe(launch);
        return result;
      },
    }
  );
  expect(await open(launch, callbackUrl)).toEqual(result);
});

test('a native cancellation or concurrent sign-in never launches a second browser', async () => {
  for (const type of ['cancel', 'locked'] as const) {
    const open = createAuthSessionOpener(
      policy,
      { pending: undefined },
      { open: async () => ({ type }) }
    );
    expect(await open(launch, callbackUrl)).toEqual({ type });
  }
});

test('sign-in rejects an unexpected destination or callback', async () => {
  for (const url of [
    'https://other.test/sso-callback',
    'https://www.example.test/chess/puzzle/1',
    '',
  ]) {
    const open = createAuthSessionOpener(
      policy,
      { pending: undefined },
      { open: async () => ({ type: 'success', url }) }
    );
    expect(() => open(launch + 'x', callbackUrl)).toThrow('destination');
    await expect(open(launch, callbackUrl)).rejects.toThrow('response');
  }
});

test('browserFinished arriving just before appUrlOpen waits for grace window so OAuth callback succeeds', async () => {
  const state: {
    pending: ((result: OpenAuthSessionResult) => void) | undefined;
    received?: boolean;
  } = { pending: undefined, received: false };
  let closedBrowser = false;
  let scheduled: (() => void) | undefined;
  let cleared = false;

  const handlers = createAuthNavigationHandlers(policy, state, {
    presentRoute: () => undefined,
    closeBrowser: async () => {
      closedBrowser = true;
    },
    scheduleTimeout: (fn) => {
      scheduled = fn;
      return () => {
        cleared = true;
        scheduled = undefined;
      };
    },
  });

  const pendingResult = new Promise<unknown>((resolve) => {
    state.pending = resolve;
  });

  handlers.onBrowserFinished();
  expect(scheduled).toBeDefined();

  handlers.onLink({ url: `${callbackUrl}?code=race` });
  expect(cleared).toBe(true);
  expect(closedBrowser).toBe(true);
  expect(await pendingResult).toEqual({
    type: 'success',
    url: `${callbackUrl}?code=race`,
  });
});

test('browserFinished resolves cancel once grace window elapses with no callback', async () => {
  const state: {
    pending: ((result: OpenAuthSessionResult) => void) | undefined;
  } = { pending: undefined };
  let scheduled: (() => void) | undefined;

  const handlers = createAuthNavigationHandlers(policy, state, {
    presentRoute: () => undefined,
    scheduleTimeout: (fn) => {
      scheduled = fn;
      return () => {
        scheduled = undefined;
      };
    },
  });

  const pendingResult = new Promise<unknown>((resolve) => {
    state.pending = resolve;
  });
  handlers.onBrowserFinished();
  scheduled?.();
  expect(await pendingResult).toEqual({ type: 'cancel' });
});

test('createShareLink forwards title, text, and resolved url to native Share', async () => {
  const calls: unknown[] = [];
  const shareLink = createShareLink(policy, {
    share: async (options) => {
      calls.push(options);
      return {};
    },
  });
  await shareLink('/space/abc', {
    title: 'Friday game night',
    text: 'Join Friday game night',
  });
  expect(calls).toEqual([
    {
      url: 'https://www.example.test/space/abc',
      title: 'Friday game night',
      text: 'Join Friday game night',
    },
  ]);
});

test('createShareLink treats user cancellation as a clean no-op', async () => {
  const shareLink = createShareLink(policy, {
    share: async () => {
      throw new Error('Share canceled');
    },
  });
  await expect(shareLink('/space/abc')).resolves.toBeUndefined();
});

const back = spyOn(history, 'back').mockImplementation(() => undefined);
afterEach(() => {
  back.mockClear();
  document.body.replaceChildren();
});
afterAll(() => back.mockRestore());

function closeOnEscape(overlay: HTMLElement): void {
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') overlay.remove();
    },
    true
  );
}

function openOverlay(role: string): HTMLElement {
  const overlay = document.createElement('div');
  overlay.setAttribute('role', role);
  overlay.setAttribute('data-open', '');
  overlay.append(document.createElement('button'));
  document.body.append(overlay);
  closeOnEscape(overlay);
  return overlay;
}

// regression: android-back-ignored-by-dialogs
test.each(['dialog', 'alertdialog', 'menu'])(
  'Android Back closes an open %s and stays on the page',
  (role) => {
    const overlay = openOverlay(role);
    overlay.querySelector('button')?.focus();
    handleBackButton({ canGoBack: true });
    expect(overlay.isConnected).toBe(false);
    expect(back).not.toHaveBeenCalled();
  }
);

test('Android Back closes a dialog that does not hold the focus', () => {
  const overlay = openOverlay('dialog');
  handleBackButton({ canGoBack: true });
  expect(overlay.isConnected).toBe(false);
});

test('Android Back closes an open Popover without navigating away and ignores inert closing overlays', () => {
  const popover = document.createElement('div');
  popover.setAttribute('data-component', 'Popover');
  document.body.append(popover);
  closeOnEscape(popover);

  handleBackButton({ canGoBack: true });
  expect(popover.isConnected).toBe(false);
  expect(back).not.toHaveBeenCalled();

  const closingWrapper = document.createElement('div');
  closingWrapper.setAttribute('inert', '');
  const closingPopover = document.createElement('div');
  closingPopover.setAttribute('data-component', 'Popover');
  closingWrapper.append(closingPopover);
  document.body.append(closingWrapper);

  handleBackButton({ canGoBack: true });
  expect(back).toHaveBeenCalledTimes(1);
});

test('Android Back leaves the page once nothing is open', () => {
  handleBackButton({ canGoBack: true });
  expect(back).toHaveBeenCalledTimes(1);
});

test('Capacitor selection haptics stay pre-warmed across foreground taps and release on background', async () => {
  const events: string[] = [];
  const controller = createCapacitorHapticsController({
    selectionStart: async () => {
      events.push('start');
    },
    selectionChanged: async () => {
      events.push('changed');
    },
    selectionEnd: async () => {
      events.push('end');
    },
    impact: async () => undefined,
    notification: async () => undefined,
  });

  controller.setForeground(true);
  controller.port.selection();
  controller.port.selection();
  controller.port.selection();
  controller.setForeground(false);
  controller.setForeground(true);
  controller.port.selection();

  for (let i = 0; i < 32; i += 1) {
    await Promise.resolve();
  }
  expect(events).toEqual([
    'start',
    'changed',
    'changed',
    'changed',
    'end',
    'start',
    'changed',
  ]);
});
