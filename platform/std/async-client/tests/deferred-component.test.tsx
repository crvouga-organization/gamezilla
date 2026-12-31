import { afterEach, describe, expect, test } from 'bun:test';
import {
  DeferredFallback,
  deferredComponent,
  setDeferredMountYield,
  setMissingNotice,
} from '@platform/async-client/deferred-component';
import {
  deliverPartsThrough,
  prefetchDeferred,
} from '@platform/async-shared/deferred';
import { setDeferredRetryPause } from '@platform/async-shared/retry-pause';
import {
  Observation,
  SampleAction,
} from '@platform/ui-evidence-client/testing';
import { render, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, Errored, Loading, Show } from 'solid-js';

function Screen(props: { readonly name: string }): JSX.Element {
  return <Observation subject="route">{props.name}</Observation>;
}

function controlledModule() {
  let attempts = 0;
  let settle: { resolve: () => void; reject: (error: Error) => void } = {
    resolve: () => undefined,
    reject: () => undefined,
  };
  const load = () => {
    attempts++;
    return new Promise<{ readonly Screen: typeof Screen }>(
      (resolve, reject) => {
        settle = {
          resolve: () => resolve({ Screen }),
          reject,
        };
      }
    );
  };
  return {
    load,
    attempts: () => attempts,
    arrive: () => settle.resolve(),
    fail: (error: Error) => settle.reject(error),
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function renderUnderErrorBoundary(
  load: () => Promise<{ readonly Screen: typeof Screen }>
): void {
  const Deferred = deferredComponent(load, 'Screen');
  render(() => (
    <Errored
      fallback={(error, reset) => (
        <SampleAction run={reset}>{errorMessage(error())}</SampleAction>
      )}
    >
      <Loading fallback={<Observation>Loading</Observation>}>
        <Deferred name="Profile" />
      </Loading>
    </Errored>
  ));
}

describe('deferredComponent', () => {
  test('shows the loading state until its module arrives', async () => {
    const module = controlledModule();
    const Deferred = deferredComponent(module.load, 'Screen');
    render(() => (
      <Loading fallback={<Observation>Loading</Observation>}>
        <Deferred name="Space" />
      </Loading>
    ));
    expect(screen.getByText('Loading')).toBeInTheDocument();
    module.arrive();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Space' })).toBeInTheDocument()
    );
  });

  test('renders at once when prefetched before it is reached', async () => {
    const module = controlledModule();
    const Deferred = deferredComponent(module.load, 'Screen');
    const prefetched = prefetchDeferred();
    module.arrive();
    await prefetched;
    render(() => (
      <Loading fallback={<Observation>Loading</Observation>}>
        <Deferred name="Settings" />
      </Loading>
    ));
    expect(
      screen.getByRole('heading', { name: 'Settings' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Loading')).toBeNull();
    expect(module.attempts()).toBe(1);
  });

  test('a failed load reaches the error boundary, and trying again reloads it', async () => {
    const module = controlledModule();
    renderUnderErrorBoundary(module.load);
    module.fail(new Error('Failed to fetch dynamically imported module'));
    const retry = await screen.findByRole('button', {
      name: 'Failed to fetch dynamically imported module',
    });
    retry.click();
    await waitFor(() => expect(module.attempts()).toBe(2));
    module.arrive();
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Profile' })
      ).toBeInTheDocument()
    );
  });
});

test('under DeferredFallback renders loading screen immediately without suspending, then swaps on arrival', async () => {
  const module = controlledModule();
  const Deferred = deferredComponent(module.load, 'Screen');
  render(() => (
    <DeferredFallback
      value={() => <Observation>Downloading screen…</Observation>}
    >
      <Deferred name="Account" />
    </DeferredFallback>
  ));
  expect(screen.getByText('Downloading screen…')).toBeInTheDocument();
  module.arrive();
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'Account' })).toBeInTheDocument()
  );
});

test('a screen can preload its board before the player opens it offline', async () => {
  const module = controlledModule();
  const Board = deferredComponent(module.load, 'Screen');
  const ready = Board.preload();
  module.arrive();
  await ready;

  render(() => <Board name="Board" />);
  expect(screen.getByRole('heading', { name: 'Board' })).toBeInTheDocument();
  expect(module.attempts()).toBe(1);
});

test('inline deferred slots with an explicit empty fallback never render the route boot spinner', async () => {
  const module = controlledModule();
  const Slot = deferredComponent(module.load, 'Screen', {
    fallback: () => null,
  });
  render(() => (
    <DeferredFallback
      value={() => (
        <Observation testId="boot-loading">Opening saved data…</Observation>
      )}
    >
      <Slot name="FriendRequests" />
    </DeferredFallback>
  ));
  expect(screen.queryByTestId('boot-loading') === null).toBe(true);
  module.arrive();
  await waitFor(() =>
    expect(
      screen.getByRole('heading', { name: 'FriendRequests' })
    ).toBeInTheDocument()
  );
});

const lost = () => new Error('Importing a module script failed.');

function Boundary(props: { readonly children: JSX.Element }): JSX.Element {
  return (
    <Errored
      fallback={(error) => (
        <Observation>{`Crashed: ${errorMessage(error())}`}</Observation>
      )}
    >
      {props.children}
    </Errored>
  );
}

function renderSlotUnderErrorBoundary(
  load: () => Promise<{ readonly Screen: typeof Screen }>,
  whenMissing?: 'reach-the-boundary'
): () => void {
  const Slot = deferredComponent(load, 'Screen', {
    fallback: () => <Observation>Slot placeholder</Observation>,
    whenMissing,
  });
  const { unmount } = render(() => (
    <Boundary>
      <Slot name="Miniplayer" />
    </Boundary>
  ));
  return unmount;
}

function pausesOnDemand(): () => void {
  let end: (() => void) | undefined;
  let quick = 2;
  setDeferredRetryPause(() => {
    if (quick > 0) {
      quick--;
      return Promise.resolve();
    }
    quick = 2;
    return new Promise((resolve) => {
      end = resolve;
    });
  });
  return () => end?.();
}

async function failEveryAttempt(
  module: ReturnType<typeof controlledModule>
): Promise<void> {
  const first = module.attempts();
  for (let attempt = first; attempt < first + 3; attempt++) {
    await waitFor(() => expect(module.attempts()).toBe(attempt));
    module.fail(lost());
  }
}

// regression: one-missing-part-takes-the-app-down
describe('a part of a page', () => {
  afterEach(() => setDeferredRetryPause(undefined));

  test('whose code was lost keeps its placeholder and arrives later', async () => {
    const later = pausesOnDemand();
    const module = controlledModule();
    renderSlotUnderErrorBoundary(module.load);
    await failEveryAttempt(module);
    for (let turn = 0; turn < 20; turn++) await Promise.resolve();
    expect(screen.queryByText(/Crashed/)).toBeNull();
    expect(screen.getByText('Slot placeholder')).toBeInTheDocument();
    expect(module.attempts()).toBe(3);

    later();
    await waitFor(() => expect(module.attempts()).toBe(4));
    module.arrive();
    expect(
      await screen.findByRole('heading', { name: 'Miniplayer' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Slot placeholder')).toBeNull();
  });

  test('is not asked for any more once it left the page', async () => {
    const later = pausesOnDemand();
    const module = controlledModule();
    const unmount = renderSlotUnderErrorBoundary(module.load);
    await failEveryAttempt(module);
    for (let turn = 0; turn < 20; turn++) await Promise.resolve();
    unmount();
    later();
    for (let turn = 0; turn < 20; turn++) await Promise.resolve();
    expect(module.attempts()).toBe(3);
  });

  test('that is nothing without its code reaches the error boundary', async () => {
    const module = controlledModule();
    renderSlotUnderErrorBoundary(module.load, 'reach-the-boundary');
    module.fail(lost());
    expect(
      await screen.findByText('Crashed: Importing a module script failed.')
    ).toBeInTheDocument();
  });

  test('still reports errors that are not download failures', async () => {
    const module = controlledModule();
    renderSlotUnderErrorBoundary(module.load);
    module.fail(new Error('Boom'));
    expect(await screen.findByText('Crashed: Boom')).toBeInTheDocument();
  });
});

function Question(props: { readonly onClose: () => void }): JSX.Element {
  return (
    <SampleAction run={() => props.onClose()}>Stop the space</SampleAction>
  );
}

function dialogModule() {
  const attempts: PromiseWithResolvers<{
    readonly Question: typeof Question;
  }>[] = [];
  const Dialog = deferredComponent(
    () => {
      const attempt = Promise.withResolvers<{
        readonly Question: typeof Question;
      }>();
      attempts.push(attempt);
      return attempt.promise;
    },
    'Question',
    {
      fallback: () => null,
      whenMissing: (props) => (
        <>
          <Observation>Not on this device</Observation>
          <SampleAction run={() => props.onRetry()}>Try again</SampleAction>
          <SampleAction run={() => props.onClose()}>Close</SampleAction>
        </>
      ),
    }
  );
  const [asked, setAsked] = createSignal(true);
  render(() => (
    <Boundary>
      <Observation>The game</Observation>
      <Show when={asked()}>
        <Dialog onClose={() => setAsked(false)} />
      </Show>
    </Boundary>
  ));
  return { attempts };
}

// regression: one-missing-part-takes-the-app-down
describe('a dialog someone asked for', () => {
  test('whose code was lost says so beside the page, and opens on another try', async () => {
    const { attempts } = dialogModule();
    expect(screen.queryByText('Not on this device')).toBeNull();
    attempts[0]?.reject(lost());
    expect(await screen.findByText('Not on this device')).toBeInTheDocument();
    expect(screen.getByText('The game')).toBeInTheDocument();

    screen.getByRole('button', { name: 'Try again' }).click();
    await waitFor(() => expect(attempts).toHaveLength(2));
    expect(screen.queryByText('Not on this device')).toBeNull();
    attempts[1]?.resolve({ Question });
    expect(
      await screen.findByRole('button', { name: 'Stop the space' })
    ).toBeInTheDocument();
    expect(screen.getByText('The game')).toBeInTheDocument();
  });

  test('can be given up like the dialog itself', async () => {
    const { attempts } = dialogModule();
    attempts[0]?.reject(lost());
    (await screen.findByRole('button', { name: 'Close' })).click();
    await waitFor(() =>
      expect(screen.queryByText('Not on this device')).toBeNull()
    );
    expect(screen.getByText('The game')).toBeInTheDocument();
    expect(attempts).toHaveLength(1);
  });

  test('still reports a dialog that is broken', async () => {
    const { attempts } = dialogModule();
    attempts[0]?.reject(new Error('Boom'));
    expect(await screen.findByText('Crashed: Boom')).toBeInTheDocument();
  });
});

function sharedNotice(props: {
  readonly visible?: boolean | undefined;
  readonly onClose: () => void;
  readonly onRetry: () => void;
}): JSX.Element {
  return (
    <Show when={props.visible}>
      <Observation>Could not open this</Observation>
      <SampleAction run={() => props.onRetry()}>Try again</SampleAction>
      <SampleAction run={() => props.onClose()}>Close</SampleAction>
    </Show>
  );
}

function Refusal(props: {
  readonly visible: boolean;
  readonly onDismiss: () => void;
}): JSX.Element {
  return <SampleAction run={() => props.onDismiss()}>Understood</SampleAction>;
}

function refusalModule(visible = true) {
  const attempts: PromiseWithResolvers<{
    readonly Refusal: typeof Refusal;
  }>[] = [];
  const Dialog = deferredComponent(
    () => {
      const attempt = Promise.withResolvers<{
        readonly Refusal: typeof Refusal;
      }>();
      attempts.push(attempt);
      return attempt.promise;
    },
    'Refusal',
    {
      fallback: () => <Observation>Waiting</Observation>,
      whenMissing: 'say-so',
    }
  );
  const heard: string[] = [];
  render(() => (
    <Boundary>
      <Dialog visible={visible} onDismiss={() => heard.push('dismiss')} />
    </Boundary>
  ));
  return { attempts, heard };
}

// regression: one-missing-part-takes-the-app-down
describe('a dialog that leaves the answer to the app', () => {
  afterEach(() => setMissingNotice(undefined));

  test('shows the notice of the app, which can ask again', async () => {
    setMissingNotice(sharedNotice);
    const { attempts } = refusalModule();
    attempts[0]?.reject(lost());
    expect(await screen.findByText('Could not open this')).toBeInTheDocument();
    screen.getByRole('button', { name: 'Try again' }).click();
    await waitFor(() => expect(attempts).toHaveLength(2));
    attempts[1]?.resolve({ Refusal });
    expect(
      await screen.findByRole('button', { name: 'Understood' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Could not open this')).toBeNull();
  });

  test('closing the notice dismisses the dialog', async () => {
    setMissingNotice(sharedNotice);
    const { attempts, heard } = refusalModule();
    attempts[0]?.reject(lost());
    (await screen.findByRole('button', { name: 'Close' })).click();
    expect(heard).toEqual(['dismiss']);
  });

  test('says nothing while nobody asked for the dialog', async () => {
    setMissingNotice(sharedNotice);
    const { attempts } = refusalModule(false);
    attempts[0]?.reject(lost());
    await waitFor(() => expect(screen.queryByText('Waiting')).toBeNull());
    expect(screen.queryByText('Could not open this')).toBeNull();
  });

  test('keeps its placeholder where the app has no notice', async () => {
    const { attempts } = refusalModule();
    attempts[0]?.reject(lost());
    for (let turn = 0; turn < 20; turn++) await Promise.resolve();
    expect(screen.getByText('Waiting')).toBeInTheDocument();
    expect(screen.queryByText(/Crashed/)).toBeNull();
  });
});

test('setDeferredMountYield separates dynamic module evaluation from component mount', async () => {
  let releaseYield: (() => void) | undefined;
  setDeferredMountYield(
    () =>
      new Promise<void>((resolve) => {
        releaseYield = resolve;
      })
  );
  try {
    const module = controlledModule();
    const Deferred = deferredComponent(module.load, 'Screen');
    render(() => (
      <DeferredFallback value={() => <Observation>Loading</Observation>}>
        <Deferred name="Battleship" />
      </DeferredFallback>
    ));
    expect(screen.getByText('Loading')).toBeInTheDocument();

    module.arrive();
    for (let turn = 0; turn < 5; turn++) await Promise.resolve();
    expect(releaseYield).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Battleship' })).toBeNull();

    releaseYield?.();
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Battleship' })
      ).toBeInTheDocument()
    );
  } finally {
    setDeferredMountYield(undefined);
  }
});

test('a delivery in place of the network brings a component anew', async () => {
  const module = controlledModule();
  const Deferred = deferredComponent(module.load, 'Screen');
  const prefetched = Deferred.preload();
  module.arrive();
  await prefetched;
  expect(Deferred.isLoaded?.()).toBe(true);
  const back = deliverPartsThrough({ bring: (fetchPart) => fetchPart() });
  expect(Deferred.isLoaded?.()).toBe(false);
  render(() => (
    <Loading fallback={<Observation>Loading</Observation>}>
      <Deferred name="Space" />
    </Loading>
  ));
  expect(screen.getByText('Loading')).toBeInTheDocument();
  module.arrive();
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'Space' })).toBeInTheDocument()
  );
  expect(module.attempts()).toBe(2);
  back();
  expect(Deferred.isLoaded?.()).toBe(true);
});
