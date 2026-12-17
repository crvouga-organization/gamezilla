import { afterEach, expect, test } from 'bun:test';
import {
  GamesBootstrapRuntime,
  type LoadedGamesRuntime,
} from '@libs/spaces-client-ts/games-bootstrap-runtime';
import type { GameDefinition } from '@libs/spaces-shared-ts/game';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { cleanup, render } from '@solidjs/testing-library';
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
