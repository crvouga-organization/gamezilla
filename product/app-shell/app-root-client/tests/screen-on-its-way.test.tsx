import { afterEach, expect, test } from 'bun:test';
import {
  DeferredFallback,
  deferredComponent,
} from '@platform/async-client/deferred-component';
import { Observation } from '@platform/ui-evidence-client/testing';
import { Journey, Page } from '@platform/ui-semantic-client/semantic-page';
import type { ComposedSubClients } from '@product/app-module-client/compose-client';
import { AppCompositionProvider } from '@product/app-root-client/app-subs-context';
import { ScreenOnItsWay } from '@product/app-root-client/boot-loading-shell';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import type { Component } from 'solid-js';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

function Passthrough(props: { readonly children: JSX.Element }): JSX.Element {
  return <>{props.children}</>;
}

const CLIENTS: ComposedSubClients = {
  subNames: [],
  routes: [],
  tabs: [
    {
      name: 'spaces',
      href: '/',
      alsoActiveUnder: ['/space'],
      order: 0,
      label: () => 'Spaces',
      destination: 'spaces',
      testID: 'tab-spaces',
    },
    {
      name: 'profile',
      href: '/profile',
      alsoActiveUnder: ['/more'],
      order: 1,
      label: () => 'Profile',
      destination: 'profile',
      testID: 'tab-profile',
    },
  ],
  Chrome: Passthrough,
  Session: Passthrough,
  tabsDocks: [],
  tabsDockPlaces: [],
  useOwnName: () => () => '',
  prefetch: () => Promise.resolve(),
};

function lateScreen(Loaded: Component) {
  const module = Promise.withResolvers<{ readonly default: Component }>();
  return {
    Screen: deferredComponent(() => module.promise),
    arrive: () => module.resolve({ default: Loaded }),
  };
}

function openAt(path: string, late: Component) {
  const history = memoryHistory();
  history.set({ value: path });
  const Router = createRouter({
    routes: [
      { path: '/', component: () => <Observation>Lobby</Observation> },
      { path: '/profile', component: () => <Observation>Me</Observation> },
      { path: `${path}`, component: late },
    ],
    history: {
      get: history.get,
      set: history.set,
      init: history.listen,
      utils: { go: history.go },
    },
  });
  renderChrome(() => (
    <AppCompositionProvider
      value={{
        clients: CLIENTS,
        loadApp: () => Promise.reject(new Error('not loaded')),
      }}
    >
      <Router>
        {(route) => (
          <Journey history="local">
            <DeferredFallback value={() => <ScreenOnItsWay />}>
              {route.children}
            </DeferredFallback>
          </Journey>
        )}
      </Router>
    </AppCompositionProvider>
  ));
}

// regression: a-screen-on-its-way-had-no-way-back
test('a screen whose code has not arrived offers the way back to its tab', async () => {
  const late = lateScreen(() => <Observation>Avatar editor</Observation>);
  openAt('/profile/avatar', late.Screen);
  expect(await screen.findByTestId(Handles.bootLoading)).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Loading…' })).toBeTruthy();
  screen.getByRole('button', { name: 'Back' }).click();
  await waitFor(() => expect(screen.getByText('Me')).toBeTruthy());
  expect(screen.queryByTestId(Handles.bootLoading)).toBeNull();
});

test('the way back from a screen outside every tab leads to the first tab', async () => {
  const late = lateScreen(() => <Observation>Daily puzzle</Observation>);
  openAt('/daily', late.Screen);
  (await screen.findByRole('button', { name: 'Back' })).click();
  await waitFor(() => expect(screen.getByText('Lobby')).toBeTruthy());
});

test('the wait gives way to the screen once its code is here', async () => {
  const late = lateScreen(() => <Observation>Avatar editor</Observation>);
  openAt('/profile/avatar', late.Screen);
  await screen.findByTestId(Handles.bootLoading);
  late.arrive();
  await waitFor(() => expect(screen.getByText('Avatar editor')).toBeTruthy());
  expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
});

test('a late part of a page that already stands brings no second header', async () => {
  const part = lateScreen(() => <Observation>Results</Observation>);
  openAt('/profile/friends', () => (
    <Page
      purpose="directory"
      route="friends"
      trail={[{ name: 'Profile', href: '/profile' }, { name: 'Friends' }]}
    >
      <part.Screen />
    </Page>
  ));
  await screen.findByTestId(Handles.bootLoading);
  expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual([
    'Friends',
  ]);
  expect(screen.getAllByRole('button', { name: 'Back' })).toHaveLength(1);
});
