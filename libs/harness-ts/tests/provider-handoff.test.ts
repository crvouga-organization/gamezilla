import { expect, test } from 'bun:test';
import { completeProviderSignIn } from '@libs/harness-ts/provider-walk';
import { providerBrowser, providerHarness } from './provider-harness-fixture';
import { unwiredDriver, unwiredDriverNode } from './unwired-driver';

test('Apple form-post in a script-running browser submits only once', async () => {
  // regression: apple-handoff-double-submit
  const app = 'http://app.test';
  let origin = 'http://apple.test';
  let clicks = 0;
  const ui = unwiredDriver({
    get: (id: string) =>
      unwiredDriverNode({
        isVisible: () => Promise.resolve(id === 'oauth-mock-form-post'),
        tap: () => {
          clicks += 1;
          throw new Error(
            'A second form submission consumes an already used OAuth state'
          );
        },
      }),
  });
  const browser = providerBrowser({
    documentControls: () => ({
      get: ui.get,
      visibleRegion: () => Promise.resolve(null),
      exposedControl: () => Promise.resolve(false),
    }),
    readyDocument: () =>
      Promise.resolve({
        origin,
        title: 'Continue to your app · OAuth · emulates',
      }),
  });
  const s = providerHarness({
    actorId: 'alice',
    browser,
    ui,
    app,
    google: 'http://google.test',
    advanceTime: () =>
      new Promise<void>((resolve) => {
        origin = app;

        resolve();
      }),
  });
  await completeProviderSignIn({
    s,
    ui,
    actorId: 'alice',
    answers: { provider: 'apple', email: 'alice@example.com' },
    done: () => Promise.resolve(origin === app),
  });
  expect(origin).toBe(app);
  expect(clicks).toBe(0);
});
