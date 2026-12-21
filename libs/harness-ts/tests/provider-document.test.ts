import { expect, test } from 'bun:test';
import {
  completeProviderSignIn,
  type ProviderHarness,
} from '@libs/harness-ts/provider-walk';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { Driver } from '@pkgs/ui-testing-root-shared-ts/driver';
import { providerBrowser, providerHarness } from './provider-harness-fixture';
import { unwiredDriver, unwiredDriverNode } from './unwired-driver';

const app = 'http://app.test';
const google = 'http://google.test';

type ConsentReturnRun = {
  readonly origins: (string | null)[];
  origin: string | null | undefined;
  ready: boolean;
  readonly taps: string[];
  readonly outcomes: boolean[];
};

function probeConsentReturn(run: ConsentReturnRun, id: string): boolean {
  if (id === Handles.authSignedInDone) {
    if (run.origin !== app)
      throw new Error(`node ${id} isVisible: departing document`);
    run.outcomes.push(run.ready);
    return run.ready;
  }
  if (run.origin !== google)
    throw new Error(`provider control on ${run.origin}`);
  return id === 'oauth-mock-consent';
}

function consentReturnUi(run: ConsentReturnRun) {
  return unwiredDriver({
    get: (id: string) =>
      unwiredDriverNode({
        isVisible: () =>
          new Promise((resolve) => {
            resolve(probeConsentReturn(run, id));
          }),
        tap: () =>
          new Promise<void>((resolve) => {
            expect(run.origin).toBe(google);
            run.taps.push(id);
            run.origin = run.origins.shift();

            resolve();
          }),
      }),
  });
}

function consentReturnHarness(
  run: ConsentReturnRun,
  ui: Driver
): ProviderHarness {
  const browser = providerBrowser({
    documentControls: () => ({
      get: ui.get,
      visibleRegion: () => Promise.resolve('oauth-mock-consent'),
      exposedControl: () => Promise.resolve(false),
    }),
    readyDocument: () =>
      new Promise((resolve) => {
        resolve(
          run.origin
            ? { origin: run.origin, title: 'Review access · OAuth · emulates' }
            : null
        );
      }),
  });
  return providerHarness({
    actorId: 'alice',
    browser,
    ui,
    app,
    google,
    advanceTime: () =>
      new Promise<void>((resolve) => {
        run.ready = run.origin === app;
        run.origin = run.origins.shift();

        resolve();
      }),
  });
}

// regression: sign-in-outcome-read-during-navigation
test('Google sign-in reads Done on the returned app document after consent', async () => {
  const run: ConsentReturnRun = {
    origins: [google, google, null, 'http://relay.test', app, app],
    origin: null,
    ready: false,
    taps: [],
    outcomes: [],
  };
  const ui = consentReturnUi(run);
  await completeProviderSignIn({
    s: consentReturnHarness(run, ui),
    ui,
    actorId: 'alice',
    answers: { provider: 'google', email: 'alice@example.com' },
    done: () =>
      new Promise((resolve) => {
        resolve(ui.get(Handles.authSignedInDone).isVisible());
      }),
  });
  expect(run.taps).toEqual(['oauth-mock-allow']);
  expect(run.outcomes).toEqual([false, true]);
});

test('the app can report a sign-in failure before it leaves for Google', async () => {
  const reads: string[] = [];
  const ui = unwiredDriver({
    get: (id: string) =>
      unwiredDriverNode({
        isVisible: () =>
          new Promise((resolve) => {
            reads.push(id);
            resolve(id === Handles.authSignInFailed);
          }),
      }),
  });
  const s = providerHarness({
    actorId: 'alice',
    browser: providerBrowser({
      documentControls: () => ({
        get: ui.get,
        visibleRegion: () => Promise.resolve(null),
        exposedControl: () => Promise.resolve(false),
      }),
      readyDocument: () => Promise.resolve({ origin: app, title: 'Account' }),
    }),
    ui,
    app,
    google,
  });
  await completeProviderSignIn({
    s,
    ui,
    actorId: 'alice',
    answers: { provider: 'google', email: 'alice@example.com' },
    done: async () =>
      (await ui.get(Handles.authSignedInDone).isVisible()) ||
      (await ui.get(Handles.authSignInFailed).isVisible()),
  });
  expect(reads).toEqual([Handles.authSignedInDone, Handles.authSignInFailed]);
});

type ReturnFromConsentRun = {
  readonly outcomeAt: number;
  readonly time: ReturnType<typeof createHarnessClock>;
  submitted: boolean;
  readonly clicks: string[];
  readonly budgets: number[];
};

const RETURN_API = 'http://relay.test';

function returnFromConsentControls(
  run: ReturnFromConsentRun,
  remainingMs: () => number
) {
  return {
    visibleRegion: () => Promise.resolve('oauth-mock-consent'),
    exposedControl: () => Promise.resolve(false),
    get: (id: string) =>
      unwiredDriverNode({
        isVisible: () =>
          new Promise((resolve) => {
            if (id === 'oauth-mock-consent') {
              resolve(true);
              return;
            }
            expect(id).toBe(Handles.authSignedInDone);
            run.budgets.push(remainingMs());
            resolve(run.time.clock.now() >= run.outcomeAt);
          }),
        tap: () =>
          new Promise<void>((resolve) => {
            run.clicks.push(id);
            run.submitted = true;

            resolve();
          }),
      }),
  };
}

function returnFromConsentDocument(run: ReturnFromConsentRun) {
  const now = run.time.clock.now();
  if (!run.submitted || now < 200)
    return { origin: google, title: 'Review access · OAuth · emulates' };
  if (now < 12_000)
    return { origin: RETURN_API, title: 'Returning to the app' };
  return { origin: app, title: 'Account' };
}

function returnFromConsentHarness(
  run: ReturnFromConsentRun,
  browser: ReturnType<typeof providerBrowser>,
  ui: Driver
): ProviderHarness {
  return providerHarness({
    actorId: 'bob',
    browser,
    ui,
    app,
    google,
    api: RETURN_API,
    timers: run.time.timers,
    scheduler: {
      virtual: false,
      clock: run.time.clock,
      starvedAdvances: () => 0,
    },
    advanceTime: (ms: number) =>
      new Promise<void>((resolve) => {
        run.time.clock.advance(ms);

        resolve();
      }),
  });
}

function returnFromConsent(outcomeAt: number) {
  const run: ReturnFromConsentRun = {
    outcomeAt,
    time: createHarnessClock(),
    submitted: false,
    clicks: [],
    budgets: [],
  };
  const browser = providerBrowser({
    documentControls: (remainingMs: () => number) =>
      returnFromConsentControls(run, remainingMs),
    currentUrl: () => Promise.resolve(app + '/sso-callback?code=private'),
    readyDocument: () =>
      new Promise((resolve) => {
        resolve(returnFromConsentDocument(run));
      }),
  });
  const ui = unwiredDriver({
    snapshotHtml: () =>
      Promise.resolve('<div data-testid="boot-loading"></div>'),
  });
  const result = completeProviderSignIn({
    s: returnFromConsentHarness(run, browser, ui),
    ui,
    actorId: 'bob',
    answers: { provider: 'google', email: 'bob@example.com' },
    done: (ui) => ui.get(Handles.authSignedInDone).isVisible(),
  });
  return { result, clicks: run.clicks, budgets: run.budgets, time: run.time };
}

// regression: quoridor-returned-sign-in-budget
test('Bob sees the app finish signing in after Google consent and the API relay', async () => {
  const { result, clicks, budgets } = returnFromConsent(16_000);
  await result;
  expect(clicks).toEqual(['oauth-mock-allow']);
  expect(budgets[0]).toBe(15_000);
  expect(budgets.at(-1)).toBe(11_000);
});

test('the returned app gets one outcome deadline and identifies a stalled boot', async () => {
  const { result, clicks, time } = returnFromConsent(Infinity);
  await expect(result).rejects.toThrow(
    /the app sign-in outcome .*at http:\/\/app\.test\/sso-callback \(app boot loading\)/
  );
  expect(time.clock.now()).toBe(27_000);
  expect(clicks).toEqual(['oauth-mock-allow']);
});
