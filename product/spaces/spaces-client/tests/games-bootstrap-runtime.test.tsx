import { afterEach, expect, test } from 'bun:test';
import {
  GamesBootstrapRuntime,
  type LoadedGamesRuntime,
  type SpaceRoomComposerModule,
} from '@product/spaces-client/games-bootstrap-runtime';
import type { GameDefinition } from '@product/spaces-shared/game';
import { composeSpaceRoomModule } from '@product/spaces-shared/load-game-plugins';
import { deferredModule } from '@platform/async-client/deferred-component';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { IdProvider } from '@platform/uuid-client/solid';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

test('a handler that returns the runtime, as a state setter does, survives a runtime change', () => {
  const time = createHarnessClock();
  const [games, setGames] = createSignal<readonly GameDefinition[]>([]);
  const published: LoadedGamesRuntime[] = [];
  render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={() => 'client-id-1'} random={() => 0.5}>
        <GamesBootstrapRuntime
          games={games()}
          clients={[]}
          onRuntime={(runtime) => {
            published.push(runtime);
            return runtime;
          }}
          onCuePort={() => undefined}
        />
      </IdProvider>
    </ClockProvider>
  ));
  flush();
  const before = published.length;

  setGames([]);
  flush();

  expect(published.length).toBeGreaterThan(before);
});

test('a retry triggered while the space room composer is loading still publishes the space room module', async () => {
  const time = createHarnessClock();
  const [retryToken, setRetryToken] = createSignal(1);
  const pending = Promise.withResolvers<SpaceRoomComposerModule>();
  const composer = deferredModule(() => pending.promise);
  const published: LoadedGamesRuntime[] = [];

  render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={() => 'client-id-1'} random={() => 0.5}>
        <GamesBootstrapRuntime
          games={[]}
          clients={[]}
          retryToken={retryToken()}
          composer={composer}
          onRuntime={(runtime) => {
            published.push(runtime);
          }}
          onCuePort={() => undefined}
        />
      </IdProvider>
    </ClockProvider>
  ));
  flush();
  expect(published.at(-1)?.spaceRoomModule).toBeUndefined();

  setRetryToken(2);
  flush();

  pending.resolve({ composeSpaceRoomModule });
  await waitFor(() => expect(published.at(-1)?.spaceRoomModule).toBeDefined());
});

test('a retry after a transient space room composer failure loads and publishes the module', async () => {
  const time = createHarnessClock();
  const [retryToken, setRetryToken] = createSignal(1);
  let attempts = 0;
  const composer = deferredModule(async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('transient composer chunk failure');
    return { composeSpaceRoomModule };
  });
  const published: LoadedGamesRuntime[] = [];

  render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={() => 'client-id-1'} random={() => 0.5}>
        <GamesBootstrapRuntime
          games={[]}
          clients={[]}
          retryToken={retryToken()}
          composer={composer}
          onRuntime={(runtime) => {
            published.push(runtime);
          }}
          onCuePort={() => undefined}
        />
      </IdProvider>
    </ClockProvider>
  ));

  await waitFor(() => expect(attempts).toBe(1));
  expect(published.at(-1)?.spaceRoomModule).toBeUndefined();

  setRetryToken(2);
  flush();

  await waitFor(() => expect(attempts).toBe(2));
  await waitFor(() => expect(published.at(-1)?.spaceRoomModule).toBeDefined());
});
