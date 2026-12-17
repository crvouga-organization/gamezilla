import { expect, mock, test } from 'bun:test';
import { eventConstructor } from '@pkgs/bun-test-solid-client-ts/native-event';
import {
  AppRouterProvider,
  StaticAppRouterProvider,
  useRouter,
} from '@pkgs/ui-root-client-ts/app-router';
import { Button } from '@pkgs/ui-root-client-ts/button';
import {
  StaticExternalUrlProvider,
  useOpenExternalUrl,
} from '@pkgs/ui-root-client-ts/external-url';
import {
  useConfirmNavigation,
  usePendingNavigation,
  usePendingOperation,
} from '@pkgs/ui-root-client-ts/pending-navigation';
import { PendingNavigationConfirmation } from '@pkgs/ui-root-client-ts/pending-navigation-provider';
import { ResponsiveSurface } from '@pkgs/ui-root-client-ts/responsive-surface';
import { KeepAlivePane } from '@pkgs/ui-root-client-ts/screen-focus';
import { SurfaceStackProvider } from '@pkgs/ui-root-client-ts/surface-stack';
import {
  LOADING_FACE_DELAY_MS,
  useMutationButton,
} from '@pkgs/ui-root-client-ts/use-mutation-button';
import { Directory } from '@pkgs/ui-semantic-client-ts/semantic-page';
import {
  browserHistory,
  createRouter,
  memoryHistory,
  useBeforeLeave,
  useLocation,
} from '@solidjs/router';
import { fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { renderUi } from './render';

function Editor(props: {
  operation: () => Promise<void>;
  dispose: () => void;
  hide: () => void;
}) {
  const router = useRouter();
  const confirmNavigation = useConfirmNavigation();
  const save = useMutationButton({
    operation: () => props.operation(),
    labels: {
      idle: 'Save',
      loading: 'Saving',
      success: 'Saved',
      error: 'Try again',
    },
  });
  onCleanup(() => props.dispose());
  return (
    <>
      <Button {...save.buttonProps} dataSet={{ testid: 'save' }} />
      <button type="button" onClick={() => router.push('/next')}>
        Next
      </button>
      <button type="button" onClick={() => confirmNavigation(props.hide)}>
        Close embedded editor
      </button>
      <a href="/next">Open next place</a>
    </>
  );
}

function BackgroundWork(props: { cancel: () => void }) {
  usePendingOperation(
    () => true,
    () => props.cancel()
  );
  return null;
}

function deferredWork() {
  let resolve: () => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const work = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { work, resolve, reject };
}

function LeaveStopwatch(props: {
  now: () => number;
  arrived: (ms: number) => void;
}) {
  const location = useLocation();
  let leftAt: number | null = null;
  useBeforeLeave(() => {
    leftAt = props.now();
  });
  createEffect(
    () => location.pathname,
    () => {
      if (leftAt !== null) props.arrived(props.now() - leftAt);
    }
  );
  return null;
}

// regression: leave-prompt-timed-as-slow-return
test.each(['link', 'browser back'] as const)(
  'a %s held by the leave prompt is timed from when the person leaves',
  async (way) => {
    const history = browserHistory();
    const original = history.get();
    history.set({ value: '/previous', replace: true, scroll: false });
    history.set({ value: '/editor', scroll: false });
    const arrivals: number[] = [];
    let now = 0;
    const Router = createRouter({
      history,
      routes: [
        { path: '/editor', component: () => <a href="/previous">Previous</a> },
        { path: '/previous', component: () => <p>Previous place</p> },
      ],
    });
    const rendered = renderUi(() => (
      <Router>
        {(props) => (
          <AppRouterProvider>
            <SurfaceStackProvider>
              <LeaveStopwatch
                now={() => now}
                arrived={(ms) => arrivals.push(ms)}
              />
              <BackgroundWork cancel={() => undefined} />
              {props.children}
              <PendingNavigationConfirmation />
            </SurfaceStackProvider>
          </AppRouterProvider>
        )}
      </Router>
    ));
    const WindowEvent = eventConstructor(window);
    const popState = () => window.dispatchEvent(new WindowEvent('popstate'));
    try {
      if (way === 'link') {
        fireEvent.click(screen.getByRole('link', { name: 'Previous' }));
      } else {
        window.history.back();
        popState();
        popState();
      }
      const leave = await screen.findByTestId('pending-navigation-leave');
      now = 9_000;
      fireEvent.click(leave);
      if (way === 'browser back') popState();
      await screen.findByText('Previous place');
      expect(arrivals).toEqual([0]);
    } finally {
      rendered.unmount();
      history.set({
        value: typeof original === 'string' ? original : original.value,
        replace: true,
        scroll: false,
      });
    }
  }
);

function setup(inDialog = false, cancelBackground?: () => void) {
  const { work, resolve, reject } = deferredWork();
  const dispose = mock();
  const [shown, setShown] = createSignal(true);
  const Router = createRouter({
    routes: [
      {
        path: '/',
        component: () => (
          <Show when={shown()} fallback={<p>Embedded editor closed</p>}>
            <Show
              when={inDialog}
              fallback={
                <Editor
                  operation={() => work}
                  dispose={dispose}
                  hide={() => setShown(false)}
                />
              }
            >
              <ResponsiveSurface
                visible
                title="Editor"
                onClose={() => setShown(false)}
                closeDataSet={{ testid: 'close-editor' }}
              >
                <Editor
                  operation={() => work}
                  dispose={dispose}
                  hide={() => setShown(false)}
                />
              </ResponsiveSurface>
            </Show>
          </Show>
        ),
      },
      { path: '/next', component: () => <p>Next place</p> },
    ],
    history: memoryHistory(),
  });
  const rendered = renderUi(() => (
    <Router>
      {(props) => (
        <AppRouterProvider>
          <SurfaceStackProvider>
            <Show when={cancelBackground}>
              {(cancel) => <BackgroundWork cancel={cancel()} />}
            </Show>
            {props.children}
            <PendingNavigationConfirmation />
          </SurfaceStackProvider>
        </AppRouterProvider>
      )}
    </Router>
  ));
  return { ...rendered, resolve, reject, dispose };
}

function reloadIsBlocked(): boolean {
  const Event = eventConstructor(window);
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

function setupCreation(width: number) {
  const { work, resolve } = deferredWork();
  const [shown, setShown] = createSignal(true);
  const push = mock(() => setShown(false));
  const router = {
    push,
    replace: mock(),
    back: mock(),
    canGoBack: () => false,
  };
  const warning = mock();
  const Lobby = () => {
    const app = useRouter();
    const guard = usePendingNavigation();
    createEffect(
      () => guard?.confirming(),
      (visible) => {
        if (visible) warning();
      }
    );
    return (
      <Directory
        route="spaces"
        trail={[{ name: 'Spaces' }]}
        creation={{
          labels: { idle: 'New space', loading: 'Opening' },
          result: 'joined-space',
          operation: async () => {
            await work;
            return () => app.push('/created');
          },
          dataSet: { testid: 'create' },
        }}
      >
        <button type="button" onClick={() => app.push('/other')}>
          Other
        </button>
      </Directory>
    );
  };
  renderUi(
    () => (
      <StaticAppRouterProvider router={router}>
        <SurfaceStackProvider>
          <KeepAlivePane paneId="lobby" active={shown}>
            <Lobby />
          </KeepAlivePane>
          <PendingNavigationConfirmation />
        </SurfaceStackProvider>
      </StaticAppRouterProvider>
    ),
    { width }
  );
  fireEvent.click(screen.getByTestId('create'));
  expect(reloadIsBlocked()).toBe(true);
  return { resolve, push, warning };
}

test.each([390, 1200])(
  'creation never opens its own departure warning at %dpx',
  async (width) => {
    const app = setupCreation(width);
    app.resolve();
    await waitFor(() => expect(app.push).toHaveBeenCalledWith('/created'));
    expect(app.warning).not.toHaveBeenCalled();
    expect(reloadIsBlocked()).toBe(false);
  }
);

test('leaving a retained lobby while creation is pending keeps the chosen destination', async () => {
  const app = setupCreation(390);
  fireEvent.click(screen.getByRole('button', { name: 'Other' }));
  fireEvent.click(screen.getByTestId('pending-navigation-leave'));
  expect(app.push).toHaveBeenCalledWith('/other');
  app.resolve();
  await waitFor(() => expect(screen.getByTestId('create')).not.toBeDisabled());
  expect(app.push).toHaveBeenCalledTimes(1);
  expect(app.warning).toHaveBeenCalledTimes(1);
});

async function startSaving(app: { clock: { advance: (ms: number) => void } }) {
  fireEvent.click(screen.getByTestId('save'));
  app.clock.advance(LOADING_FACE_DELAY_MS);
  await screen.findByRole('button', { name: 'Saving' });
}

test('staying keeps a pending mutation mounted and leaving disposes it only after confirmation', async () => {
  const app = setup();
  expect(reloadIsBlocked()).toBe(false);
  await startSaving(app);
  expect(reloadIsBlocked()).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByTestId('pending-navigation-warning')).toBeInTheDocument();
  expect(app.dispose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('pending-navigation-stay'));
  expect(screen.queryByTestId('pending-navigation-warning')).toBeNull();
  expect(screen.getByRole('button', { name: 'Saving' })).toBeInTheDocument();
  expect(reloadIsBlocked()).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  fireEvent.click(screen.getByTestId('pending-navigation-leave'));
  expect(await screen.findByText('Next place')).toBeInTheDocument();
  expect(app.dispose).toHaveBeenCalledTimes(1);
  expect(reloadIsBlocked()).toBe(false);
  app.resolve();
});

test('embedded navigation keeps its owner alive until departure is confirmed', async () => {
  const app = setup();
  await startSaving(app);
  fireEvent.click(
    screen.getByRole('button', { name: 'Close embedded editor' })
  );
  expect(app.dispose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('pending-navigation-stay'));
  expect(app.dispose).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Close embedded editor' })
  );
  fireEvent.click(screen.getByTestId('pending-navigation-leave'));
  expect(screen.getByText('Embedded editor closed')).toBeInTheDocument();
  expect(app.dispose).toHaveBeenCalledTimes(1);
  app.resolve();
});

test('router links also require confirmation while a mutation is pending', async () => {
  const app = setup();
  await startSaving(app);
  fireEvent.click(screen.getByRole('link', { name: 'Open next place' }));
  expect(screen.getByTestId('pending-navigation-warning')).toBeInTheDocument();
  expect(app.dispose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('pending-navigation-leave'));
  expect(await screen.findByText('Next place')).toBeInTheDocument();
  expect(app.dispose).toHaveBeenCalledTimes(1);
  app.resolve();
});

test('dismissing a dialog keeps its mutation mounted until departure is confirmed', async () => {
  const app = setup(true);
  await startSaving(app);
  fireEvent.click(screen.getByTestId('close-editor'));
  expect(app.dispose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('pending-navigation-stay'));
  expect(app.dispose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('close-editor'));
  fireEvent.click(screen.getByTestId('pending-navigation-leave'));
  expect(screen.getByText('Embedded editor closed')).toBeInTheDocument();
  expect(app.dispose).toHaveBeenCalledTimes(1);
  expect(reloadIsBlocked()).toBe(false);
  app.resolve();
});

test('closing a dialog cancels only work belonging to that dialog', async () => {
  const cancelBackground = mock();
  const app = setup(true, cancelBackground);
  await startSaving(app);
  fireEvent.click(screen.getByTestId('close-editor'));
  fireEvent.click(screen.getByTestId('pending-navigation-leave'));
  expect(app.dispose).toHaveBeenCalledTimes(1);
  expect(cancelBackground).not.toHaveBeenCalled();
  expect(reloadIsBlocked()).toBe(true);
  app.resolve();
});

test('closing an idle dialog does not interrupt work elsewhere', () => {
  const cancelBackground = mock();
  const app = setup(true, cancelBackground);
  fireEvent.click(screen.getByTestId('close-editor'));
  expect(app.dispose).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('pending-navigation-warning')).toBeNull();
  expect(cancelBackground).not.toHaveBeenCalled();
  expect(reloadIsBlocked()).toBe(true);
  app.resolve();
});

test.each(['success', 'failure'] as const)(
  'reload protection clears after mutation %s',
  async (outcome) => {
    const app = setup();
    await startSaving(app);
    if (outcome === 'success') app.resolve();
    else app.reject(new Error('The save was refused.'));
    expect(await screen.findByTestId('toast')).toHaveTextContent(
      outcome === 'success' ? 'Saved' : 'Try again'
    );
    expect(reloadIsBlocked()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Next place')).toBeInTheDocument();
    expect(screen.queryByTestId('pending-navigation-warning')).toBeNull();
  }
);

test('finishing during confirmation makes the requested departure safe', async () => {
  const app = setup();
  await startSaving(app);
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  app.resolve();
  expect(await screen.findByText('Next place')).toBeInTheDocument();
  expect(screen.queryByTestId('pending-navigation-warning')).toBeNull();
  expect(reloadIsBlocked()).toBe(false);
  expect(app.dispose).toHaveBeenCalledTimes(1);
});

function Checkout(props: { provider: Promise<string> }) {
  const openExternalUrl = useOpenExternalUrl();
  const subscribe = useMutationButton({
    operation: async (allowDeparture) => {
      const url = await props.provider;
      allowDeparture();
      await openExternalUrl(url);
    },
    labels: {
      idle: 'Subscribe',
      loading: 'Opening',
      success: 'Opened',
      error: 'Try again',
    },
  });
  return (
    <Button {...subscribe.buttonProps} dataSet={{ testid: 'subscribe' }} />
  );
}

// regression: billing-checkout-held-by-unload-guard
// regression: checkout-bypasses-other-pending-work
test.each([false, true])(
  'leaving for checkout protects concurrent work (%s)',
  async (background) => {
    let provide: (url: string) => void = () => undefined;
    const provider = new Promise<string>((resolve) => {
      provide = resolve;
    });
    const heldDepartures: boolean[] = [];
    const Router = createRouter({
      routes: [
        { path: '/', component: () => <Checkout provider={provider} /> },
      ],
      history: memoryHistory(),
    });
    const { clock } = renderUi(() => (
      <StaticExternalUrlProvider
        open={() => {
          heldDepartures.push(reloadIsBlocked());
          return Promise.resolve();
        }}
      >
        <Router>
          {(props) => (
            <AppRouterProvider>
              <SurfaceStackProvider>
                <Show when={background}>
                  <BackgroundWork cancel={() => undefined} />
                </Show>
                {props.children}
              </SurfaceStackProvider>
            </AppRouterProvider>
          )}
        </Router>
      </StaticExternalUrlProvider>
    ));
    fireEvent.click(screen.getByTestId('subscribe'));
    clock.advance(LOADING_FACE_DELAY_MS);
    await screen.findByRole('button', { name: 'Opening' });
    expect(reloadIsBlocked()).toBe(true);
    provide('https://provider.example/c/pay/cs_test_person');
    await waitFor(() => expect(heldDepartures).toEqual([background]));
  }
);
