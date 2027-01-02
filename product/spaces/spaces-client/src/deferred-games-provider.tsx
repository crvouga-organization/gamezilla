import { deferredModule } from '@platform/async-client/deferred-component';
import { createArrival } from '@platform/async-client/live-read';
import { useWaitForPaint } from '@platform/clock-client/use-wait-for-paint';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import {
  type GameCuePort,
  GameCuePortProvider,
  TurnGamesProvider,
} from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, Show, untrack } from 'solid-js';
import type {
  DeferredGameRegistry,
  GameRegistry,
} from './game-registry-source';
import {
  EnsureGamesLoadedContext,
  useGamesOnRequest,
} from './game-registry-source';
import type { LoadedGamesRuntime } from './games-bootstrap-runtime';
import { GamesRegistryProvider } from './games-registry-context';
import { SpaceModesProvider } from './space-modes-provider';
import { SpaceModuleProvider } from './space-module-context';

const unknownRules = (): never => {
  throw new Error('Unknown or ambiguous game rules');
};

const EMPTY_TURN_GAMES: TurnGames = {
  games: [],
  forPosition: unknownRules,
  byId: unknownRules,
  turnsForPosition: () => undefined,
  simulation: () => undefined,
  forControl: unknownRules,
  offers: () => false,
  capability: () => undefined,
};

const GAMES_BOOTSTRAP_RUNTIME = deferredModule(
  () => import('./games-bootstrap-runtime')
);

export const preloadGamesBootstrapRuntime = GAMES_BOOTSTRAP_RUNTIME.load;

function LazyGamesRuntimeMount(props: {
  readonly registry: GameRegistry | null;
  readonly retryToken: number;
  readonly onRuntime: (runtime: LoadedGamesRuntime) => void;
  readonly onCuePort: (port: GameCuePort | undefined) => void;
}): JSX.Element {
  const runtime = createArrival(GAMES_BOOTSTRAP_RUNTIME, {
    wanted: () => props.registry !== null,
    hurry: () => props.retryToken,
  });
  const readyEntry = () => {
    const arrived = runtime();
    const registry = props.registry;
    return arrived !== undefined && registry !== null
      ? { Component: arrived.GamesBootstrapRuntime, registry }
      : null;
  };
  return (
    <Show when={readyEntry()} keyed>
      {(entry) => (
        <entry.Component
          games={entry.registry.games}
          clients={entry.registry.clients}
          retryToken={props.retryToken}
          onRuntime={props.onRuntime}
          onCuePort={props.onCuePort}
        />
      )}
    </Show>
  );
}

/**
 * Loads the games when something asks for them. Games and modes are announced
 * only together with their rules, because a mode looks its rules up as soon as
 * it is shown. Until then a pressed mode waits.
 */
export function DeferredGamesProvider(props: {
  readonly registry: DeferredGameRegistry;
  readonly children: JSX.Element;
}): JSX.Element {
  const source = untrack(() => props.registry);
  const waitForPaint = useWaitForPaint();
  const [loaded, setLoaded] = createSignal<GameRegistry | null>(
    source.current()
  );
  const [runtime, setRuntime] = createSignal<LoadedGamesRuntime | null>(null);
  const games = useGamesOnRequest(source, async () => {
    if (await waitForPaint()) return source.load();
    throw new Error('nobody waits for the games any more');
  });
  const playable = () => (runtime() === null ? null : loaded());
  let activeCuePort: GameCuePort | undefined;
  const delegatingPort: GameCuePort = {
    play: (cue) => activeCuePort?.play(cue),
    feel: (cue) => activeCuePort?.feel?.(cue),
    ambience: (theme) => activeCuePort?.ambience?.(theme) ?? (() => undefined),
  };
  onCleanup(source.subscribe(() => setLoaded(source.current())));
  return (
    <EnsureGamesLoadedContext value={games.request}>
      <SpaceModuleProvider value={() => runtime()?.spaceRoomModule}>
        <GamesRegistryProvider value={playable()?.clients ?? []}>
          <SpaceModesProvider value={playable()?.modes ?? []}>
            <TurnGamesProvider
              rules={runtime()?.rules ?? EMPTY_TURN_GAMES}
              presentations={runtime()?.presentations ?? []}
            >
              <GameCuePortProvider port={delegatingPort}>
                <LazyGamesRuntimeMount
                  registry={loaded()}
                  retryToken={games.requests()}
                  onRuntime={(next) => setRuntime(next)}
                  onCuePort={(next) => {
                    activeCuePort = next;
                  }}
                />
                {props.children}
              </GameCuePortProvider>
            </TurnGamesProvider>
          </SpaceModesProvider>
        </GamesRegistryProvider>
      </SpaceModuleProvider>
    </EnsureGamesLoadedContext>
  );
}
