import { afterEach, expect, test } from 'bun:test';
import { LeaveSpaceModalProvider } from '@libs/spaces-client-ts/leave-space-modal-provider';
import { StopSpaceModalProvider } from '@libs/spaces-client-ts/stop-space-modal-provider';
import { createSpacesClient } from '@libs/spaces-client-ts/sub-client';
import { DeferredFallback } from '@pkgs/async-root-client-ts/deferred-component';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import { cleanup, render } from '@solidjs/testing-library';
import { Errored } from 'solid-js';

afterEach(cleanup);

test('closed leave and stop dialogs mount without opening space data subscriptions', () => {
  const screen = render(() => (
    <StopSpaceModalProvider>
      <LeaveSpaceModalProvider>
        <Observation testId="app">Ready</Observation>
      </LeaveSpaceModalProvider>
    </StopSpaceModalProvider>
  ));
  expect(screen.getByTestId('app').textContent).toBe('Ready');
});

test('spaces sub-client defines prefetch so end/leave modals are loaded before going offline', () => {
  const client = createSpacesClient({
    registry: { games: [], clients: [] },
  });
  expect(client.prefetch).toBeDefined();
});

test('spaces sub-client prefetch resolves the /space/:id route component before going offline', async () => {
  const client = createSpacesClient({
    registry: { games: [], clients: [] },
  });
  await client.prefetch?.();
  const route = client.routes.find((entry) => entry.path === '/space/:id');
  expect(route).toBeDefined();
  const SpaceRoute = route?.component;
  expect(SpaceRoute).toBeDefined();

  let showedDeferredFallback = false;
  render(() => (
    <Errored fallback={() => <Observation testId="rendered-sync" />}>
      <DeferredFallback
        value={() => {
          showedDeferredFallback = true;
          return <Observation testId="deferred-loading" />;
        }}
      >
        {SpaceRoute !== undefined ? <SpaceRoute /> : null}
      </DeferredFallback>
    </Errored>
  ));

  expect(showedDeferredFallback).toBe(false);
});
