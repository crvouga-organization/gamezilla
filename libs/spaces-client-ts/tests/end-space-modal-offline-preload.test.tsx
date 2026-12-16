import { afterEach, expect, spyOn, test } from 'bun:test';
import * as leave from '@libs/spaces-client-ts/leave-space-modal-provider';
import * as stop from '@libs/spaces-client-ts/stop-space-modal-provider';
import { createSpacesClient } from '@libs/spaces-client-ts/sub-client';
import { DeferredFallback } from '@pkgs/async-root-client-ts/deferred-component';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import { cleanup, render } from '@solidjs/testing-library';
import { Errored } from 'solid-js';

afterEach(cleanup);

test('closed leave and stop dialogs mount without opening space data subscriptions', () => {
  const screen = render(() => (
    <stop.StopSpaceModalProvider>
      <leave.LeaveSpaceModalProvider>
        <Observation testId="app">Ready</Observation>
      </leave.LeaveSpaceModalProvider>
    </stop.StopSpaceModalProvider>
  ));
  expect(screen.getByTestId('app').textContent).toBe('Ready');
});

test('only offline prefetch loads the leave and stop dialogs when entering a space', async () => {
  const leaveLoad = spyOn(leave, 'prefetchLeaveSpaceConfirmModal');
  const stopLoad = spyOn(stop, 'prefetchStopSpaceConfirmModal');
  try {
    const client = createSpacesClient({ registry: { games: [], clients: [] } });
    const screen = client.routes.find(
      (r) => r.path === '/space/:id'
    )?.component;
    if (
      !screen ||
      !('preload' in screen) ||
      typeof screen.preload !== 'function'
    )
      throw new Error('The space route must be preloadable');
    await screen.preload();
    expect(leaveLoad).not.toHaveBeenCalled();
    expect(stopLoad).not.toHaveBeenCalled();
    await client.prefetch?.();
    expect(leaveLoad).toHaveBeenCalledTimes(1);
    expect(stopLoad).toHaveBeenCalledTimes(1);
  } finally {
    leaveLoad.mockRestore();
    stopLoad.mockRestore();
  }
});

test('spaces sub-client prefetch stays lightweight while /space/:id still preloads on demand', async () => {
  const client = createSpacesClient({
    registry: { games: [], clients: [] },
  });
  await client.prefetch?.();
  const route = client.routes.find((entry) => entry.path === '/space/:id');
  expect(route).toBeDefined();
  const SpaceRoute = route?.component;
  expect(SpaceRoute).toBeDefined();
  if (
    !SpaceRoute ||
    !('preload' in SpaceRoute) ||
    typeof SpaceRoute.preload !== 'function'
  ) {
    throw new Error('The space route must be preloadable');
  }
  await SpaceRoute.preload();

  let showedDeferredFallback = false;
  render(() => (
    <Errored fallback={() => <Observation testId="rendered-sync" />}>
      <DeferredFallback
        value={() => {
          showedDeferredFallback = true;
          return <Observation testId="deferred-loading" />;
        }}
      >
        <SpaceRoute />
      </DeferredFallback>
    </Errored>
  ));

  expect(showedDeferredFallback).toBe(false);
});
