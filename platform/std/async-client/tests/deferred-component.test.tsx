import { describe, expect, test } from 'bun:test';
import {
  DeferredFallback,
  deferredComponent,
  setDeferredMountYield,
} from '@platform/async-client/deferred-component';
import {
  deliverPartsThrough,
  prefetchDeferred,
} from '@platform/async-shared/deferred';
import {
  Observation,
  SampleAction,
} from '@platform/ui-evidence-client/testing';
import { render, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { Errored, Loading } from 'solid-js';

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

function renderSlotUnderErrorBoundary(
  load: () => Promise<{ readonly Screen: typeof Screen }>,
  optional: boolean
): void {
  const Slot = deferredComponent(load, 'Screen', {
    fallback: () => <Observation>Slot placeholder</Observation>,
    optional,
  });
  render(() => (
    <Errored
      fallback={(error) => (
        <Observation>{`Crashed: ${errorMessage(error())}`}</Observation>
      )}
    >
      <Slot name="Miniplayer" />
    </Errored>
  ));
}

describe('optional deferred slot', () => {
  test('a slot code download that fails keeps the fallback instead of crashing the app', async () => {
    const module = controlledModule();
    renderSlotUnderErrorBoundary(module.load, true);
    module.fail(new Error('Importing a module script failed.'));
    await waitFor(() => expect(module.attempts()).toBe(1));
    for (let turn = 0; turn < 5; turn++) await Promise.resolve();
    expect(screen.queryByText(/Crashed/)).toBeNull();
    expect(screen.getByText('Slot placeholder')).toBeInTheDocument();
  });

  test('a download that fails in a required slot still reaches the error boundary', async () => {
    const module = controlledModule();
    renderSlotUnderErrorBoundary(module.load, false);
    module.fail(new Error('Importing a module script failed.'));
    expect(
      await screen.findByText('Crashed: Importing a module script failed.')
    ).toBeInTheDocument();
  });

  test('an optional slot still reports errors that are not download failures', async () => {
    const module = controlledModule();
    renderSlotUnderErrorBoundary(module.load, true);
    module.fail(new Error('Boom'));
    expect(await screen.findByText('Crashed: Boom')).toBeInTheDocument();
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
