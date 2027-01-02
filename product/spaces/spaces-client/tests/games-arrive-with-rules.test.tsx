import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { IdProvider } from '@platform/uuid-client/solid';
import { DeferredGamesProvider } from '@product/spaces-client/deferred-games-provider';
import { createDeferredGameRegistry } from '@product/spaces-client/game-registry-source';
import { useGamesRegistry } from '@product/spaces-client/games-registry-context';
import { useSpaceModuleReady } from '@product/spaces-client/space-module-context';
import { useTurnRules } from '@product/turn-game-client/turn-games-context';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, untrack } from 'solid-js';
import { readyGame } from './space-games-menu';

afterEach(cleanup);

test('games are announced only once their rules are here, so an opened mode can use them', async () => {
  const time = createHarnessClock();
  const registry = createDeferredGameRegistry(() =>
    Promise.resolve({ games: [], clients: [readyGame()] })
  );
  await registry.load();
  const rulesSeenWithGames: TurnGames[] = [];
  let isFullyLoaded = (): boolean => false;
  let currentRules = (): TurnGames | null => null;

  function Probe(): JSX.Element {
    const games = useGamesRegistry();
    const rules = useTurnRules();
    isFullyLoaded = useSpaceModuleReady();
    currentRules = rules;
    createEffect(
      () => (games.length > 0 ? rules() : null),
      (seen) => {
        if (seen !== null) rulesSeenWithGames.push(seen);
      }
    );
    return null;
  }

  render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={() => 'client-id-1'} random={() => 0.5}>
        <DeferredGamesProvider registry={registry}>
          <Probe />
        </DeferredGamesProvider>
      </IdProvider>
    </ClockProvider>
  ));

  await waitFor(() => expect(untrack(isFullyLoaded)).toBe(true));
  expect(new Set(rulesSeenWithGames)).toEqual(
    new Set([present(untrack(currentRules), 'rules')])
  );
});
