import { expect, test } from 'bun:test';
import {
  createHarnessIdps,
  HARNESS_GOOGLE_REDIRECT_URI,
  harnessAppleClientKeys,
  harnessIdpAccountId,
} from '@libs/harness-ts/idp';
import type { ProviderHarness } from '@libs/harness-ts/provider-walk';
import { completeProviderSignIn } from '@libs/harness-ts/provider-walk';
import { HARNESS_GOOGLE_CLIENT_ID } from '@libs/sub-shared-ts/harness-constants';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { VirtualClock } from '@pkgs/harness-root-shared-ts/clock';
import { createVirtualClock } from '@pkgs/harness-root-shared-ts/clock';
import type { Driver } from '@pkgs/ui-testing-root-shared-ts/driver';
import { providerBrowser, providerHarness } from './provider-harness-fixture';
import { unwiredDriver, unwiredDriverNode } from './unwired-driver';

const google = 'http://google.test';
const app = 'http://app.test';

type Page = readonly [origin: string, title: string];

type ChooserRun = {
  readonly chooserHeading: string | undefined;
  readonly staleTitle: boolean;
  readonly chooserNavigatesDuringPress: boolean;
  readonly pages: readonly Page[];
  readonly accountId: string;
  readonly accountButton: string;
  readonly taps: string[];
  readonly markerBudgets: number[];
  index: number;
  readonly clock: VirtualClock;
};

function googlePages(separator: string): readonly Page[] {
  return [
    [google, `Choose an account ${separator} OAuth ${separator} emulates`],
    [google, `Choose an account ${separator} OAuth ${separator} emulates`],
    [google, `Review access ${separator} OAuth ${separator} emulates`],
    [google, `Review access ${separator} OAuth ${separator} emulates`],
    [google, `Continue to your app ${separator} OAuth ${separator} emulates`],
    [app, 'Account'],
  ];
}

function currentPage(run: ChooserRun): Page {
  return present(run.pages[run.index], 'pages[index]');
}

function chooserNavigated(run: ChooserRun): boolean {
  return (
    (!run.staleTitle && run.index === 1) || run.index === 3 || run.index === 4
  );
}

function chooserMarkerVisible(run: ChooserRun, id: string): boolean {
  if (id === 'oauth-mock-chooser') return run.index <= 1;
  if (id === 'oauth-mock-consent') return run.index === 2;
  return !run.staleTitle && id === run.accountButton && run.index === 0;
}

function probeChooserVisibility(run: ChooserRun, id: string): boolean {
  if (run.staleTitle && id === 'oauth-mock-chooser')
    throw new Error(
      'opener.cdp(Runtime.evaluate) [loading=false, navigation metadata changed=false] #1 pending'
    );
  if (chooserNavigated(run))
    throw new Error(
      `node ${id} isVisible: Inspected target navigated or closed`
    );
  return chooserMarkerVisible(run, id);
}

function chooserNode(run: ChooserRun, id: string) {
  return unwiredDriverNode({
    attribute: (key: string) =>
      new Promise((resolve) => {
        resolve(
          id === run.accountButton && key === 'value' ? run.accountId : null
        );
      }),
    isVisible: () =>
      new Promise((resolve) => {
        resolve(probeChooserVisibility(run, id));
      }),
    tap: () => {
      run.taps.push(id);
      run.index += 1;
      if (run.chooserNavigatesDuringPress && id === run.accountButton)
        return Promise.reject(
          new Error('Inspected target navigated or closed; the element is gone')
        );
      return Promise.resolve();
    },
  });
}

function chooserUi(run: ChooserRun) {
  return unwiredDriver({ get: (id: string) => chooserNode(run, id) });
}

function chooserBrowser(run: ChooserRun, ui: Driver) {
  return providerBrowser({
    documentControls: (remainingMs: () => number) => ({
      visibleRegion: (origin: string, regions: Record<string, string>) =>
        new Promise((resolve) => {
          expect(origin).toBe(google);
          run.markerBudgets.push(remainingMs());
          resolve(
            regions[present(run.chooserHeading, 'chooserHeading')] ?? null
          );
        }),
      exposedControl: (origin: string, testId: string) =>
        new Promise((resolve) => {
          expect(origin).toBe(google);
          expect(testId).toBe(run.accountButton);
          resolve(run.index === 0);
        }),
      get: (id: string) => {
        if (id === 'oauth-mock-chooser') run.markerBudgets.push(remainingMs());
        return ui.get(id);
      },
    }),
    readyDocument: () =>
      new Promise((resolve) => {
        run.clock.advance(420);
        const [origin, title] = currentPage(run);
        resolve({
          origin,
          title:
            run.staleTitle && origin === google && run.index < 2
              ? 'Account'
              : title,
        });
      }),
  });
}

function chooserHarness(run: ChooserRun, ui: Driver): ProviderHarness {
  return providerHarness({
    actorId: 'alice',
    browser: chooserBrowser(run, ui),
    ui,
    app,
    google,
    scheduler: { virtual: false, clock: run.clock, starvedAdvances: () => 0 },
    advanceTime: () => {
      if (run.index === 1 || run.index === 3 || run.index === 4) run.index += 1;
      return Promise.resolve();
    },
  });
}

async function checkGoogleSignIn(
  separator: string,
  chooserHeading?: string,
  chooserNavigatesDuringPress = false
): Promise<void> {
  const accountId = harnessIdpAccountId('alice@example.com');
  const run: ChooserRun = {
    chooserHeading,
    staleTitle: chooserHeading !== undefined,
    chooserNavigatesDuringPress,
    pages: googlePages(separator),
    accountId,
    accountButton: 'oauth-mock-account-' + accountId,
    taps: [],
    markerBudgets: [],
    index: 0,
    clock: createVirtualClock(),
  };
  const ui = chooserUi(run);
  await completeProviderSignIn({
    s: chooserHarness(run, ui),
    ui: {
      get: () => {
        throw new Error('provider control resolved through popup discovery');
      },
    },
    actorId: 'alice',
    answers: { provider: 'google', email: 'alice@example.com' },
    done: () =>
      new Promise((resolve) => {
        resolve(currentPage(run)[0] === app);
      }),
  });
  expect(run.markerBudgets).toEqual(
    run.staleTitle ? [14_580, 14_580] : [14_580]
  );
  expect(run.taps).toEqual([run.accountButton, 'oauth-mock-allow']);
  expect(currentPage(run)[0]).toBe(app);
}

// regression: provider-chooser-navigation
// regression: chrome-provider-title-escape
test.each(['·', String.raw`\u00b7`])(
  'Google chooser and consent are answered once with native title separator %s',
  (separator) => checkGoogleSignIn(separator)
);

// regression: word-tiles-unknown-provider-document
// regression: battleship-unknown-provider-first-read
// regression: listed-provider-account-signup
test('Alice answers a visible Google chooser while its native title still belongs to the app', async () => {
  const { google: idp } = createHarnessIdps({
    clock: { now: () => 1_700_000_000_000 },
    appleKeys: await harnessAppleClientKeys(),
    toApi: () => () =>
      new Promise((resolve) => {
        resolve(new Response(null, { status: 204 }));
      }),
  });
  idp.addAccount({ handle: 'alice', email: 'alice@example.com' });
  const url = new URL('/o/oauth2/v2/auth', idp.origin);
  url.search = new URLSearchParams({
    client_id: HARNESS_GOOGLE_CLIENT_ID,
    redirect_uri: HARNESS_GOOGLE_REDIRECT_URI,
    response_type: 'code',
    scope: 'openid email profile',
    prompt: 'select_account',
    state: 'test-state',
  }).toString();
  const response = await idp.fetch(url.href);
  expect(response.status).toBe(200);
  const doc = new DOMParser().parseFromString(
    await response.text(),
    'text/html'
  );
  const chooser = doc.querySelector('[data-testid="oauth-mock-chooser"]');
  const heading = chooser?.querySelector('h1')?.textContent;
  const id = harnessIdpAccountId('alice@example.com');
  expect(
    chooser
      ?.querySelector(`[data-testid="oauth-mock-account-${id}"]`)
      ?.getAttribute('value')
  ).toBe(id);
  if (!heading) throw new Error('The provider chooser needs a heading');
  await checkGoogleSignIn('·', heading);
});

// regression: provider-account-press-navigates-before-acknowledgement
test('an account press that navigates before acknowledgement observes consent without pressing again', () =>
  checkGoogleSignIn('·', undefined, true));

const SIGNED_OUT_ACCOUNT =
  'oauth-mock-account-' + harnessIdpAccountId('bob@test.dev');

type SessionChooser = {
  everyAccount: boolean;
  signedIn: boolean;
  readonly taps: string[];
};

function sessionChooserOffers(run: SessionChooser, id: string): boolean {
  if (run.signedIn) return false;
  if (id === SIGNED_OUT_ACCOUNT) return run.everyAccount;
  if (id === 'oauth-mock-use-another-account') return !run.everyAccount;
  return true;
}

function sessionChooserUi(run: SessionChooser) {
  return unwiredDriver({
    get: (id: string) =>
      unwiredDriverNode({
        isVisible: () =>
          new Promise((resolve) => {
            resolve(sessionChooserOffers(run, id));
          }),
        tap: () => {
          run.taps.push(id);
          if (id === SIGNED_OUT_ACCOUNT) run.signedIn = true;
          else run.everyAccount = true;
          return Promise.resolve();
        },
      }),
  });
}

function sessionChooserBrowser(run: SessionChooser, ui: Driver) {
  return providerBrowser({
    documentControls: () => ({
      get: ui.get,
      visibleRegion: () => Promise.resolve(null),
      exposedControl: (_origin: string, id: string) =>
        new Promise((resolve) => {
          resolve(sessionChooserOffers(run, id));
        }),
    }),
    readyDocument: () =>
      new Promise((resolve) => {
        resolve(
          run.signedIn
            ? { origin: app, title: 'Account' }
            : { origin: google, title: 'Choose an account · OAuth · emulates' }
        );
      }),
  });
}

// regression: provider-chooser-signed-in-accounts-only
test('a second person on a signed-in browser is found under another account', async () => {
  const run: SessionChooser = {
    everyAccount: false,
    signedIn: false,
    taps: [],
  };
  const ui = sessionChooserUi(run);
  await completeProviderSignIn({
    s: providerHarness({
      actorId: 'bob',
      browser: sessionChooserBrowser(run, ui),
      ui,
      app,
      google,
    }),
    ui,
    actorId: 'bob',
    answers: { provider: 'google', email: 'bob@test.dev' },
    done: () =>
      new Promise((resolve) => {
        resolve(run.signedIn);
      }),
  });
  expect(run.taps).toEqual([
    'oauth-mock-use-another-account',
    SIGNED_OUT_ACCOUNT,
  ]);
});
