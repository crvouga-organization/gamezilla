// @io-wall-ok timers
import { App, type BackButtonListenerEvent } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Share } from '@capacitor/share';
import type {
  OpenAuthSession,
  OpenAuthSessionResult,
} from '@pkgs/auth-root-shared-ts/open-auth-session';

export type LinkPolicy = {
  readonly callbackUrl: string;
  readonly route: (href: string) => string | null;
};

async function openExternalUrl(href: string): Promise<void> {
  const url = new URL(href);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('External navigation requires an HTTPS URL');
  }
  await Browser.open({ url: url.href });
}

function presentRoute(path: string): void {
  if (location.pathname + location.search + location.hash !== path) {
    history.pushState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
}

const OPEN_OVERLAY =
  '[role="dialog"], [role="alertdialog"], [role="menu"][data-open], [data-modal-open="true"]';

export function handleBackButton(press: BackButtonListenerEvent): void {
  if (document.querySelector(OPEN_OVERLAY) !== null) {
    const focused = document.activeElement ?? document.body;
    focused.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      })
    );
    return;
  }
  if (press.canGoBack || (location.pathname !== '/' && history.length > 1)) {
    history.back();
    return;
  }
  void App.minimizeApp().catch(() => undefined);
}

export type ShareLinkPayload = {
  readonly title?: string | undefined;
  readonly text?: string | undefined;
};

type NativeShare = Pick<typeof Share, 'share'>;

export function createShareLink(
  policy: LinkPolicy,
  nativeShare: NativeShare = Share
) {
  return async (path: string, details?: ShareLinkPayload): Promise<void> => {
    const url = new URL(path, policy.callbackUrl).href;
    if (policy.route(url) === null) throw new Error('Invalid shared route');
    try {
      await nativeShare.share({
        url,
        ...(details?.title ? { title: details.title } : {}),
        ...(details?.text ? { text: details.text } : {}),
      });
    } catch (error) {
      if (
        !(
          error instanceof Error &&
          /^(?:Share canceled|Share canceled\.)$/.test(error.message)
        )
      ) {
        throw error;
      }
    }
  };
}

type AuthSession = {
  open(options: { url: string }): Promise<OpenAuthSessionResult>;
};

const authSession = registerPlugin<AuthSession>('AuthSession');

export function createAuthSessionOpener(
  policy: LinkPolicy,
  state: { pending: ((result: OpenAuthSessionResult) => void) | undefined },
  native?: AuthSession
): OpenAuthSession {
  return (url, callback) => {
    if (callback !== policy.callbackUrl) {
      throw new Error('Unexpected authentication callback');
    }
    if (state.pending) return Promise.resolve({ type: 'locked' });
    if (native) {
      if (new URL(url).searchParams.get('callbackUrl') !== callback)
        throw new Error('Unexpected authentication destination');
      return native.open({ url }).then((result) => {
        if (result.type !== 'success') return result;
        if (!result.url || policy.route(result.url) === null)
          throw new Error('Untrusted authentication response');
        const parsed = new URL(result.url);
        if (parsed.origin + parsed.pathname !== callback)
          throw new Error('Unexpected authentication response');
        return result;
      });
    }
    return new Promise((resolve, reject) => {
      state.pending = resolve;
      void openExternalUrl(url).catch((error: unknown) => {
        if (state.pending === resolve) {
          state.pending = undefined;
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    });
  };
}

const OAUTH_CANCEL_GRACE_MS = 400;

export type AuthNavigationCoordinatorPorts = {
  readonly presentRoute: (path: string) => void;
  readonly closeBrowser?: (() => Promise<void>) | undefined;
  readonly scheduleTimeout?:
    | ((fn: () => void, ms: number) => () => void)
    | undefined;
};

function wallScheduleTimeout(fn: () => void, ms: number): () => void {
  const id = globalThis.setTimeout(fn, ms);
  return () => globalThis.clearTimeout(id);
}

export function createAuthNavigationHandlers(
  policy: LinkPolicy,
  state: {
    pending: ((result: OpenAuthSessionResult) => void) | undefined;
    received?: boolean;
  },
  ports: AuthNavigationCoordinatorPorts = {
    presentRoute,
    closeBrowser: () => Browser.close(),
  }
) {
  const schedule = ports.scheduleTimeout ?? wallScheduleTimeout;
  let cancelTimer: (() => void) | undefined;

  const clearCancel = () => {
    cancelTimer?.();
    cancelTimer = undefined;
  };

  const finish = (result: OpenAuthSessionResult) => {
    clearCancel();
    const resolve = state.pending;
    state.pending = undefined;
    resolve?.(result);
  };

  const onBrowserFinished = () => {
    if (state.pending === undefined || cancelTimer !== undefined) return;
    cancelTimer = schedule(() => {
      cancelTimer = undefined;
      finish({ type: 'cancel' });
    }, OAUTH_CANCEL_GRACE_MS);
  };

  const onLink = ({ url }: { url: string }) => {
    const route = policy.route(url);
    if (route === null) return;
    state.received = true;
    const parsed = new URL(url);
    if (
      state.pending &&
      parsed.origin + parsed.pathname === policy.callbackUrl
    ) {
      finish({ type: 'success', url });
      void ports.closeBrowser?.().catch(() => undefined);
    } else {
      ports.presentRoute(route);
    }
  };

  return { finish, onBrowserFinished, onLink };
}

export async function capacitorNavigation(policy: LinkPolicy) {
  const state: {
    pending: ((result: OpenAuthSessionResult) => void) | undefined;
    received: boolean;
  } = { pending: undefined, received: false };
  const { onBrowserFinished, onLink } = createAuthNavigationHandlers(
    policy,
    state
  );
  const [, , , launch] = await Promise.all([
    App.addListener('appUrlOpen', onLink),
    App.addListener('backButton', handleBackButton),
    Browser.addListener('browserFinished', onBrowserFinished),
    App.getLaunchUrl(),
  ]);
  if (launch && !state.received) onLink(launch);
  return {
    callbackUrl: policy.callbackUrl,
    openAuthSession: createAuthSessionOpener(
      policy,
      state,
      Capacitor.isPluginAvailable('AuthSession') ? authSession : undefined
    ),
    openExternalUrl,
    shareLink: createShareLink(policy),
  };
}
