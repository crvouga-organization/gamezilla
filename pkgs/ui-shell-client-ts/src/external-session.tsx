import { present } from '@pkgs/assert-root-shared-ts/present';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import { Match, onSettled, Show, Switch } from 'solid-js';
import { contentHost } from './private-content-host';
import { DocumentPage } from './private-external-document';

export type ExternalPage =
  | { readonly kind: 'loading'; readonly url: string }
  | { readonly kind: 'document'; readonly url: string; readonly html: string }
  | {
      readonly kind: 'error';
      readonly url: string;
      readonly message: string;
    };

export type ExternalTab = {
  readonly id: number;
  readonly page: ExternalPage;
};

export type FormFields =
  | Readonly<Record<string, string>>
  | readonly (readonly [string, string])[];

export type ExternalSession = {
  readonly tab: () => ExternalTab | null;
  readonly address: () => string | null;
  readonly navigate: (url: string) => void;
  readonly post: (action: string, fields: FormFields) => void;
  readonly close: () => void;
};

const HARNESS_BROWSER_TEST_IDS = {
  sheet: 'harness-browser',
  close: 'harness-browser-close',
  address: 'harness-browser-address',
} as const;

type SessionProps = {
  readonly browser: ExternalSession;
  readonly environment: 'interactive' | 'simulation';
};

function interceptLinks(
  element: HTMLElement,
  pageUrl: () => string,
  navigate: (url: string) => void
): () => void {
  const onClick = (event: MouseEvent): void => {
    if (event.defaultPrevented || event.button !== 0) return;
    const anchor = event
      .composedPath()
      .find(
        (node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement
      );
    const href = anchor?.getAttribute('href');
    if (href === undefined || href === null || href.startsWith('#')) return;
    event.preventDefault();
    navigate(new URL(href, pageUrl()).toString());
  };
  element.addEventListener('click', onClick);
  return () => element.removeEventListener('click', onClick);
}

function PageBody(props: {
  readonly browser: ExternalSession;
  readonly page: ExternalPage;
}): JSX.Element {
  const navigate = (url: string): void => props.browser.navigate(url);
  return (
    <Switch>
      <Match when={props.page.kind === 'document' ? props.page : undefined}>
        {(page) => (
          <DocumentPage
            html={page().html}
            navigate={navigate}
            post={(action, fields) => props.browser.post(action, fields)}
            url={page().url}
          />
        )}
      </Match>
      <Match when={props.page.kind === 'error' ? props.page : undefined}>
        {(page) => (
          <p role="alert" class="p-6 text-sm">
            This page can't be reached: {page().message}
          </p>
        )}
      </Match>
      <Match when={props.page.kind === 'loading'}>
        <p role="status" class="p-6 text-sm opacity-60">
          Loading…
        </p>
      </Match>
    </Switch>
  );
}

function ShadowPage(props: {
  readonly children: () => JSX.Element;
}): JSX.Element {
  const mount = contentHost();
  let host: HTMLDivElement | undefined;
  onSettled(() => {
    const root = present(host, 'shadow page host').attachShadow({
      mode: 'open',
    });
    return mount(root, props.children);
  });
  return <div class="min-h-full" ref={host} />;
}

function Sheet(props: {
  readonly browser: ExternalSession;
  readonly tab: ExternalTab;
  readonly environment: 'interactive' | 'simulation';
}): JSX.Element {
  let body: HTMLDivElement | undefined;
  onSettled(() => {
    return interceptLinks(
      present(body, 'browser sheet body'),
      () => props.browser.address() ?? props.tab.page.url,
      (url) => props.browser.navigate(url)
    );
  });
  const host = (): string => {
    const address = props.browser.address() ?? props.tab.page.url;
    return new URL(address).host;
  };
  const page = (): JSX.Element => (
    <PageBody browser={props.browser} page={props.tab.page} />
  );
  return (
    <div
      role="dialog"
      aria-label={host()}
      class="absolute inset-0 z-harness-browser flex flex-col bg-system-canvas text-system-text color-scheme-system"
      data-testid={HARNESS_BROWSER_TEST_IDS.sheet}
    >
      <div class="flex h-11 shrink-0 items-center gap-2 border-system-text/10 border-b bg-system-canvas px-2">
        <SdkButton
          aria-label="Close"
          class="flex size-8 items-center justify-center rounded-full text-lg leading-none hover:bg-system-text/10"
          data-testid={HARNESS_BROWSER_TEST_IDS.close}
          onClick={() => props.browser.close()}
          type="button"
        >
          ×
        </SdkButton>
        <span
          class="min-w-0 flex-1 truncate rounded-full bg-system-text/5 px-3 py-1 text-center text-xs opacity-70"
          data-testid={HARNESS_BROWSER_TEST_IDS.address}
        >
          {host()}
        </span>
        <span class="size-8" />
      </div>
      <div class="min-h-0 flex-1 overflow-auto" ref={body}>
        <Show fallback={page()} when={props.environment === 'interactive'}>
          <ShadowPage>{page}</ShadowPage>
        </Show>
      </div>
    </div>
  );
}

export function ExternalJourney(props: SessionProps): JSX.Element {
  return (
    <Show keyed when={props.browser.tab()}>
      {(tab) => (
        <Sheet
          browser={props.browser}
          environment={props.environment}
          tab={tab}
        />
      )}
    </Show>
  );
}

import { KeyboardShortcutScope } from '@pkgs/ui-root-client-ts/keyboard-shortcut-scope';
import { TestViewportProvider } from '@pkgs/ui-root-client-ts/test-viewport';

/** Isolate a simulated user's screen and input ownership from other actors. */
export function SimulatedUser(props: {
  device: { width: number; height: number };
  active: boolean;
  children: JSX.Element;
}): JSX.Element {
  const device = {
    get width() {
      return props.device.width;
    },
    get height() {
      return props.device.height;
    },
  };
  return (
    <TestViewportProvider value={device}>
      <KeyboardShortcutScope active={props.active}>
        {props.children}
      </KeyboardShortcutScope>
    </TestViewportProvider>
  );
}
