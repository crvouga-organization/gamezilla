import { expect, test } from 'bun:test';
import { harnessIdpAccountId } from '@libs/harness-ts/idp';
import {
  completeProviderSignIn,
  type ProviderHarness,
} from '@libs/harness-ts/provider-walk';
import type { Driver } from '@pkgs/ui-testing-root-shared-ts/driver';
import { providerBrowser, providerHarness } from './provider-harness-fixture';
import { unwiredDriver, unwiredDriverNode } from './unwired-driver';

test.each([
  ['Choose an account · OAuth · emulates', 'chooser'],
  ['bob@example.com', 'unknown provider page'],
])(
  'a stalled first marker read records its native page classification',
  async (title, page) => {
    const google = 'http://google.test';
    const failure =
      page === 'chooser'
        ? 'document-node oauth-mock-chooser isVisible: opener.cdp(Runtime.evaluate) pending'
        : 'view visibleRegion: opener.cdp(Accessibility.getFullAXTree) pending';
    const ui = unwiredDriver({
      get: () =>
        unwiredDriverNode({
          isVisible: () => Promise.reject(new Error(failure)),
        }),
    });
    const browser = providerBrowser({
      documentControls: () => ({
        get: ui.get,
        visibleRegion: () => Promise.reject(new Error(failure)),
        exposedControl: () => Promise.reject(new Error(failure)),
      }),
      readyDocument: () => Promise.resolve({ origin: google, title }),
    });
    const s = providerHarness({
      actorId: 'bob',
      browser,
      ui,
      app: 'http://app.test',
      google,
    });
    await expect(
      completeProviderSignIn({
        s,
        ui,
        actorId: 'bob',
        answers: { provider: 'google', email: 'bob@example.com' },
        done: () => Promise.resolve(false),
      })
    ).rejects.toThrow(
      new Error(
        `a provider sign-in screen (bob, google, last submitted: none; observed: none) (reading: ${page}): ${failure}`
      )
    );
  }
);

const TIMED_OUT_GOOGLE = 'http://google.test';
const TIMED_OUT_API = 'http://api.test';
const TIMED_OUT_APP = 'http://app.test';

const TIMED_OUT_CHOOSER = {
  origin: TIMED_OUT_GOOGLE,
  title: 'Choose an account · OAuth · emulates',
};

const TIMED_OUT_PAGES = [
  TIMED_OUT_CHOOSER,
  TIMED_OUT_CHOOSER,
  null,
  {
    origin: TIMED_OUT_GOOGLE,
    title: 'Continue to your app · OAuth · emulates',
  },
  { origin: TIMED_OUT_API, title: 'Relay' },
  { origin: TIMED_OUT_GOOGLE, title: 'bob@example.com' },
  { origin: TIMED_OUT_GOOGLE, title: 'Review access · OAuth · emulates' },
];

type TimedOutRun = {
  index: number;
  readonly taps: string[];
};

function timedOutNode(run: TimedOutRun, id: string) {
  return unwiredDriverNode({
    attribute: () =>
      new Promise((resolve) => {
        resolve(harnessIdpAccountId('bob@example.com'));
      }),
    isVisible: () =>
      new Promise((resolve) => {
        resolve(run.index === 0);
      }),
    tap: () =>
      new Promise<void>((resolve) => {
        run.taps.push(id);
        run.index += 1;

        resolve();
      }),
  });
}

function timedOutBrowser(run: TimedOutRun, ui: Driver) {
  return providerBrowser({
    documentControls: () => ({
      get: ui.get,
      visibleRegion: () => Promise.resolve(null),
      exposedControl: () =>
        new Promise((resolve) => {
          resolve(run.index === 0);
        }),
    }),
    readyDocument: () =>
      new Promise((resolve) => {
        resolve(TIMED_OUT_PAGES[run.index] ?? null);
      }),
  });
}

function timedOutHarness(run: TimedOutRun, ui: Driver): ProviderHarness {
  return providerHarness({
    actorId: 'bob',
    browser: timedOutBrowser(run, ui),
    ui,
    app: TIMED_OUT_APP,
    google: TIMED_OUT_GOOGLE,
    api: TIMED_OUT_API,
    advanceTime: () =>
      new Promise<void>((resolve) => {
        run.index = Math.min(run.index + 1, TIMED_OUT_PAGES.length - 1);

        resolve();
      }),
  });
}

// regression: provider-wait-evidence
test('a timed-out sign-in identifies the person, submitted screen and recent native documents', async () => {
  const run: TimedOutRun = { index: 0, taps: [] };
  const ui = unwiredDriver({ get: (id: string) => timedOutNode(run, id) });
  await expect(
    completeProviderSignIn({
      s: timedOutHarness(run, ui),
      ui,
      actorId: 'bob',
      answers: { provider: 'google', email: 'bob@example.com' },
      done: () => Promise.resolve(false),
    })
  ).rejects.toThrow(
    new Error(
      'Timed out after 15000ms waiting for a provider sign-in screen (bob, google, last submitted: chooser; observed: provider return → API relay → unknown provider page without a visible form → consent marker absent)'
    )
  );
  expect(run.taps).toHaveLength(1);
  expect(run.taps[0]).toMatch(/^oauth-mock-account-/);
});
