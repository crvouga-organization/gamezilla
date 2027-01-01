import { describe, expect, test } from 'bun:test';
import {
  DeferredFallback,
  deferredComponent,
} from '@pkgs/async-root-client-ts/deferred-component';
import { prefetchDeferred } from '@pkgs/async-root-shared-ts/deferred';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { Observation, SampleAction } from '@pkgs/ui-evidence-client-ts/testing';
import { render, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { Errored, flush, Loading } from 'solid-js';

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

function paintedFrames() {
  const waiting = new Map<number, (timestampMs: number) => void>();
  let nextId = 0;
  const port: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => {
      const id = ++nextId;
      waiting.set(id, callback);
      return id;
    },
    cancel: (id) => {
      waiting.delete(id);
    },
  };
  return {
    port,
    pendingCount: () => waiting.size,
    paint: (): void => {
      const due = [...waiting.values()];
      waiting.clear();
      for (const callback of due) callback(0);
    },
  };
}

describe('deferredComponent paint boundary', () => {
  test('waits one painted frame after a cold lazy module arrives before mounting its tree', async () => {
    const { clock, timers } = createHarnessClock();
    const frames = paintedFrames();
    const module = controlledModule();
    const Deferred = deferredComponent(module.load, 'Screen');

    render(() => (
      <ClockProvider clock={clock} timers={timers} frame={frames.port}>
        <Loading fallback={<Observation>Loading</Observation>}>
          <Deferred name="Battleship" />
        </Loading>
      </ClockProvider>
    ));
    expect(screen.getByText('Loading')).toBeInTheDocument();

    module.arrive();
    for (let turn = 0; turn < 5; turn++) await Promise.resolve();
    expect(screen.queryByRole('heading', { name: 'Battleship' })).toBeNull();
    expect(frames.pendingCount()).toBe(1);

    frames.paint();
    clock.advance(0);
    flush();
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Battleship' })
      ).toBeInTheDocument()
    );
  });

  test('waits one painted frame under DeferredFallback and cancels cleanly on unmount', async () => {
    const { clock, timers } = createHarnessClock();
    const frames = paintedFrames();
    const module = controlledModule();
    const Deferred = deferredComponent(module.load, 'Screen');

    const view = render(() => (
      <ClockProvider clock={clock} timers={timers} frame={frames.port}>
        <DeferredFallback value={() => <Observation>Loading…</Observation>}>
          <Deferred name="WordTiles" />
        </DeferredFallback>
      </ClockProvider>
    ));
    expect(screen.getByText('Loading…')).toBeInTheDocument();

    module.arrive();
    for (let turn = 0; turn < 5; turn++) await Promise.resolve();
    expect(screen.queryByRole('heading', { name: 'WordTiles' })).toBeNull();
    expect(frames.pendingCount()).toBe(1);

    view.unmount();
    expect(frames.pendingCount()).toBe(0);
  });
});
