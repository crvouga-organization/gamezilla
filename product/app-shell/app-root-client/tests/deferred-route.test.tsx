import { afterEach, expect, spyOn, test } from 'bun:test';
import { i18n } from '@lingui/core';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AppPreferences } from '@platform/design-system-client/application-host';
import { createMotionPreference } from '@platform/device-shared/motion-preference';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskSession } from '@platform/ui-semantic-client/testing';
import { BootLoadingShell } from '@product/app-root-client/boot-loading-shell';
import { RootErrorBoundary } from '@product/app-root-client/root-error-boundary';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
import { Handles } from '@product/test-ids-shared/handles';

import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, render, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { Loading } from 'solid-js';

afterEach(cleanup);

function SpaceScreen(): JSX.Element {
  return <Observation subject="route">Space</Observation>;
}

function deferredSpace() {
  let attempts = 0;
  let settle: {
    arrive: () => void;
    fail: (error: Error) => void;
  } = {
    arrive: () => undefined,
    fail: () => undefined,
  };
  const Screen = deferredComponent(() => {
    attempts++;
    return new Promise<{ readonly SpaceScreen: typeof SpaceScreen }>(
      (resolve, reject) => {
        settle = { arrive: () => resolve({ SpaceScreen }), fail: reject };
      }
    );
  }, 'SpaceScreen');
  return {
    Screen,
    attempts: () => attempts,
    arrive: () => settle.arrive(),
    fail: (error: Error) => settle.fail(error),
  };
}

function mountApp(space: ReturnType<typeof deferredSpace>) {
  const harness = createHarnessClock();
  const history = memoryHistory();
  const Router = createRouter({
    routes: [
      {
        path: '/',
        component: () => <Observation subject="route">Spaces</Observation>,
      },
      { path: '/space/:id', component: space.Screen },
    ],
    history: {
      get: history.get,
      set: history.set,
      init: history.listen,
      utils: { go: history.go },
    },
  });
  render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={harness.clock} timers={harness.timers}>
        <TaskSession scope="content" collection={{ width: 320, height: 480 }}>
          <AppPreferences
            kv={new KvImplInMemory()}
            motion={createMotionPreference()}
          >
            <RootErrorBoundary
              copyError={async () => undefined}
              goToSpaces={() => undefined}
            >
              <Router>
                {(route) => (
                  <Loading fallback={<BootLoadingShell />}>
                    {route.children}
                  </Loading>
                )}
              </Router>
            </RootErrorBoundary>
          </AppPreferences>
        </TaskSession>
      </ClockProvider>
    </I18nProvider>
  ));
  return { open: (path: string) => history.set({ value: path }) };
}

function visible(): string {
  const heading = screen.queryByRole('heading');
  if (heading !== null) return heading.textContent ?? '';
  return document.querySelector(`[data-testid="${Handles.bootLoading}"]`) ===
    null
    ? ''
    : 'Opening saved data…';
}

test('a screen opened before its code has arrived shows a loading state, never nothing', async () => {
  const space = deferredSpace();
  const app = mountApp(space);
  await waitFor(() => expect(visible()).toBe('Spaces'));
  app.open('/space/s1');
  await waitFor(() => expect(space.attempts()).toBe(1));
  expect(['Spaces', 'Opening saved data…']).toContain(visible());
  space.arrive();
  await waitFor(() => expect(visible()).toBe('Space'));
});

test('an ordinary screen load error can be retried in place', async () => {
  const space = deferredSpace();
  const app = mountApp(space);
  await waitFor(() => expect(visible()).toBe('Spaces'));
  app.open('/space/s1');
  await waitFor(() => expect(space.attempts()).toBe(1));
  space.fail(new Error('Screen data unavailable'));
  const retry = await screen.findByRole('button', { name: 'Try again' });
  expect(screen.queryByRole('button', { name: 'Reload app' })).toBeNull();
  retry.click();
  await waitFor(() => expect(space.attempts()).toBe(2));
  space.arrive();
  await waitFor(() => expect(visible()).toBe('Space'));
});

// regression: lazy-route-retry-stale-module
test('a failed board download waits for an explicit reload and keeps saved data', async () => {
  const reload = spyOn(globalThis.location, 'reload').mockImplementation(
    () => undefined
  );
  const route = globalThis.location.href;
  const saved = '{"pendingMoves":[{"cell":7,"value":3}]}';
  localStorage.setItem('lazy-route-regression-work', saved);
  try {
    const space = deferredSpace();
    const app = mountApp(space);
    await waitFor(() => expect(visible()).toBe('Spaces'));
    app.open('/space/s1');
    await waitFor(() => expect(space.attempts()).toBe(1));
    space.fail(
      new TypeError(
        `Failed to fetch dynamically imported module: https://www.${PRODUCT.brand.domain}/assets/chess-board-B11ikE-J.js`
      )
    );
    const primary = await screen.findByRole('button', { name: 'Reload app' });
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain(
      'Check your connection'
    );
    screen.getByRole('button', { name: 'More help' }).click();
    expect(screen.getByRole('button', { name: 'Reload app' })).toBe(primary);
    expect(screen.getByRole('button', { name: 'Copy error' })).toBeEnabled();
    expect(reload).not.toHaveBeenCalled();
    primary.click();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(space.attempts()).toBe(1);
    expect(globalThis.location.href).toBe(route);
    expect(localStorage.getItem('lazy-route-regression-work')).toBe(saved);
  } finally {
    reload.mockRestore();
    localStorage.removeItem('lazy-route-regression-work');
  }
});

// regression: silent-reload-on-screen-download
test('download failures on successive screens never restart the app automatically', async () => {
  const reload = spyOn(globalThis.location, 'reload').mockImplementation(
    () => undefined
  );
  try {
    for (const failure of [
      'Unable to preload CSS for /assets/board-12345678.css',
      'Failed to fetch dynamically imported module: /assets/account-abcdefgh.js',
      'Importing a module script failed',
    ]) {
      const space = deferredSpace();
      const app = mountApp(space);
      await waitFor(() => expect(visible()).toBe('Spaces'));
      app.open('/space/s1');
      await waitFor(() => expect(space.attempts()).toBe(1));
      space.fail(new TypeError(failure));
      await screen.findByRole('button', { name: 'Reload app' });
      expect(reload).not.toHaveBeenCalled();
      cleanup();
    }
  } finally {
    reload.mockRestore();
  }
});
