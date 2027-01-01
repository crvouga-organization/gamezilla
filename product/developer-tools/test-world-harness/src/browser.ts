import { assert } from '@platform/assert-shared/singleton';
import { oauthNavigation } from '@platform/sign-in-inhouse-shared/oauth-navigation';
import type {
  OpenAuthSession,
  OpenAuthSessionResult,
} from '@platform/sign-in-shared/auth-client-port';
import type { OpenExternalUrl } from '@platform/ui-semantic-client/semantic-navigation';
import { HARNESS_SERVER_URL } from '@product/app-module-shared/harness-constants';
import type { ServerHttp } from '@product/app-module-shared/sync';
import type {
  AskBeforeLeaving,
  ExternalPage,
  ExternalSession,
  ExternalTab,
  FormFields,
} from '@product/ui-shell-client/external-session';
import { type Accessor, createSignal } from 'solid-js';

import { requestHref } from './http-request';

const MAX_HOPS = 12;

export type HarnessBrowser = ExternalSession & {
  readonly fetch: ServerHttp;
  readonly setAddress: (url: string) => void;
  readonly openAuthSession: OpenAuthSession;
  readonly openExternalUrl: OpenExternalUrl;
  readonly onReturnToApp: (listener: (path: string) => void) => () => void;
  readonly askBeforeLeaving: AskBeforeLeaving;
  readonly wouldAsk: () => boolean;
};

type PendingAuth = {
  readonly callbackUrl: string;
  readonly resolve: (result: OpenAuthSessionResult) => void;
};

export function browserLookup(
  browsers: ReadonlyMap<string, HarnessBrowser>
): (id: string) => HarnessBrowser {
  return (id) => {
    const browser = browsers.get(id);
    assert.defined(browser, `harness browser missing for ${id}`);
    return browser;
  };
}

function createCookieJar(): {
  header(url: string): string;
  absorb(url: string, response: Response): void;
} {
  const jars = new Map<string, Map<string, string>>();
  const jarOf = (url: string): Map<string, string> => {
    const host = new URL(url).host;
    let jar = jars.get(host);
    if (jar === undefined) {
      jar = new Map();
      jars.set(host, jar);
    }
    return jar;
  };
  return {
    header: (url) =>
      [...jarOf(url)].map(([name, value]) => `${name}=${value}`).join('; '),
    absorb(url, response) {
      for (const raw of response.headers.getSetCookie()) {
        const pair = raw.split(';')[0] ?? '';
        const at = pair.indexOf('=');
        if (at > 0) jarOf(url).set(pair.slice(0, at), pair.slice(at + 1));
      }
    },
  };
}

function withCookies(network: ServerHttp): ServerHttp {
  const jar = createCookieJar();
  return async (input, init) => {
    const url = requestHref(input);
    const headers = new Headers(init?.headers);
    const cookies = jar.header(url);
    if (cookies.length > 0) headers.set('cookie', cookies);
    const response = await network(url, { ...init, headers });
    jar.absorb(url, response);
    return response;
  };
}

function isAppUrl(url: URL, appOrigin: string | null): boolean {
  if (url.origin === appOrigin) return true;
  return url.origin === HARNESS_SERVER_URL && !url.pathname.startsWith('/api/');
}

type FormPost = {
  readonly url: URL;
  readonly fields: FormFields;
};

type Hop = URL | FormPost;

function hopUrl(hop: Hop): URL {
  return hop instanceof URL ? hop : hop.url;
}

function isPairList(
  fields: FormFields
): fields is readonly (readonly [string, string])[] {
  return Array.isArray(fields);
}

function formBody(fields: FormFields): string {
  const pairs = isPairList(fields)
    ? fields.map(([name, value]): [string, string] => [name, value])
    : fields;
  return new URLSearchParams(pairs).toString();
}

function isHtml(response: Response): boolean {
  return (response.headers.get('content-type') ?? '').includes('text/html');
}

async function landedOn(
  hop: Hop,
  response: Response
): Promise<ExternalPage | Hop> {
  const url = hopUrl(hop);
  const navigation = oauthNavigation(response, url.href);
  if (navigation !== null) {
    await response.body?.cancel();
    return navigation.preserveMethod && !(hop instanceof URL)
      ? { ...hop, url: navigation.url }
      : navigation.url;
  }
  if (isHtml(response)) {
    return { kind: 'document', url: url.href, html: await response.text() };
  }
  await response.body?.cancel();
  return {
    kind: 'error',
    url: url.href,
    message: `${String(response.status)} ${response.statusText}`.trim(),
  };
}

function requestInitFor(hop: Hop): RequestInit {
  if (hop instanceof URL) return { redirect: 'manual' };
  return {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: formBody(hop.fields),
  };
}

function createLiveValue<T>(initial: T): {
  readonly read: Accessor<T>;
  readonly write: (next: T) => void;
} {
  let current = initial;
  const [version, setVersion] = createSignal(0);
  return {
    read: () => {
      version();
      return current;
    },
    write: (next) => {
      current = next;
      setVersion((count) => count + 1);
    },
  };
}

function createAppReturns(): {
  readonly notify: (hop: Hop) => void;
  readonly subscribe: HarnessBrowser['onReturnToApp'];
} {
  const listeners = new Set<(path: string) => void>();
  return {
    notify: (hop) => {
      const url = hopUrl(hop);
      for (const listener of [...listeners]) {
        listener(`${url.pathname}${url.search}${url.hash}`);
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

type Show = (page: ExternalPage | null) => void;

function createTabState(): {
  readonly tab: ReturnType<typeof createLiveValue<ExternalTab | null>>;
  readonly address: ReturnType<typeof createLiveValue<string | null>>;
  readonly show: Show;
} {
  const tab = createLiveValue<ExternalTab | null>(null);
  const address = createLiveValue<string | null>(null);
  let nextId = 1;
  const show: Show = (page) => {
    tab.write(page === null ? null : { id: nextId++, page });
    address.write(page === null || page.kind === 'question' ? null : page.url);
  };
  return { tab, address, show };
}

type AuthFlow = {
  readonly begin: (
    callbackUrl: string,
    resolve: PendingAuth['resolve']
  ) => void;
  readonly awaitsCallback: (url: URL) => boolean;
  readonly finish: (result: OpenAuthSessionResult) => void;
};

function createAuthFlow(onAuthSuccess: (() => void) | undefined): AuthFlow {
  let pending: PendingAuth | null = null;
  return {
    begin: (callbackUrl, resolve) => {
      pending = { callbackUrl, resolve };
    },
    awaitsCallback: (url) =>
      pending !== null && url.href.startsWith(pending.callbackUrl),
    finish: (result) => {
      const settled = pending;
      pending = null;
      if (settled === null) return;
      if (result.type === 'success') onAuthSuccess?.();
      settled.resolve(result);
    },
  };
}

function createLeaveGuards(): Pick<
  HarnessBrowser,
  'askBeforeLeaving' | 'wouldAsk'
> {
  const guards = new Set<() => boolean>();
  return {
    askBeforeLeaving: (mustAsk) => {
      guards.add(mustAsk);
      return () => {
        guards.delete(mustAsk);
      };
    },
    wouldAsk: () => [...guards].some((mustAsk) => mustAsk()),
  };
}

type NavigatorArgs = {
  readonly fetch: ServerHttp;
  readonly appOrigin: () => string | null;
  readonly tab: ExternalSession['tab'];
  readonly show: Show;
  readonly auth: AuthFlow;
  readonly returns: ReturnType<typeof createAppReturns>;
};

type Settled = ExternalPage | 'signed-in' | 'app' | Hop;

function createNavigator(args: NavigatorArgs): {
  readonly run: (start: Hop) => void;
} {
  const settle = async (hop: Hop): Promise<Settled> => {
    const url = hopUrl(hop);
    if (args.auth.awaitsCallback(url)) {
      args.auth.finish({ type: 'success', url: url.href });
      return 'signed-in';
    }
    if (isAppUrl(url, args.appOrigin())) return 'app';
    const response = await args.fetch(url.href, requestInitFor(hop));
    return await landedOn(hop, response);
  };

  const load = async (start: Hop, loading: ExternalPage): Promise<void> => {
    let hop = start;
    args.show(loading);
    for (let count = 0; count < MAX_HOPS; count += 1) {
      const next = await settle(hop);
      if (args.tab()?.page !== loading) return;
      if (next === 'app' || next === 'signed-in') {
        args.show(null);
        args.auth.finish({ type: 'cancel' });
        if (next === 'app' && count > 0) args.returns.notify(hop);
        return;
      }
      if (next instanceof URL || 'fields' in next) {
        hop = next;
        continue;
      }
      args.show(next);
      return;
    }
    args.show({
      kind: 'error',
      url: hopUrl(hop).href,
      message: 'Too many redirects',
    });
  };

  const run = (start: Hop): void => {
    const loading: ExternalPage = { kind: 'loading', url: hopUrl(start).href };
    void load(start, loading).catch((err: unknown) => {
      if (args.tab()?.page !== loading) return;
      args.show({
        kind: 'error',
        url: hopUrl(start).href,
        message: err instanceof Error ? err.message : String(err),
      });
    });
  };
  return { run };
}

export function createHarnessBrowser(args: {
  readonly network: ServerHttp;
  readonly appOrigin: () => string | null;
  readonly onAuthSuccess?: () => void;
}): HarnessBrowser {
  const fetch = withCookies(args.network);
  const { tab, address, show } = createTabState();
  const auth = createAuthFlow(args.onAuthSuccess);
  const returns = createAppReturns();
  const { run } = createNavigator({
    fetch,
    appOrigin: args.appOrigin,
    tab: tab.read,
    show,
    auth,
    returns,
  });
  const guards = createLeaveGuards();
  const navigate = (url: string): void => run(new URL(url));
  const leaveApp = (url: string): void => {
    if (guards.wouldAsk()) show({ kind: 'question', url });
    else navigate(url);
  };

  return {
    ...guards,
    tab: tab.read,
    address: address.read,
    fetch,
    navigate,
    post: (action, fields) => run({ url: new URL(action), fields }),
    setAddress: address.write,
    close: () => {
      show(null);
      auth.finish({ type: 'cancel' });
    },
    openAuthSession: (authorizationUrl, callbackUrl) => {
      auth.finish({ type: 'cancel' });
      const { promise, resolve } =
        Promise.withResolvers<OpenAuthSessionResult>();
      auth.begin(callbackUrl, resolve);
      leaveApp(authorizationUrl);
      return promise;
    },
    openExternalUrl: (url) => {
      leaveApp(url);
      return Promise.resolve();
    },
    onReturnToApp: returns.subscribe,
  };
}
