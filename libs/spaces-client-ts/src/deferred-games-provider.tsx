import { deferredModule } from '@pkgs/async-root-client-ts/deferred-component';
import {
  type GameCuePort,
  GameCuePortProvider,
  TurnGamesProvider,
} from '@pkgs/turn-game-client-ts/turn-games-context';
import type { TurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import type {
  DeferredGameRegistry,
  GameRegistry,
} from './game-registry-source';
import { EnsureGamesLoadedContext } from './game-registry-source';
import type { LoadedGamesRuntime } from './games-bootstrap-runtime';
import { GamesRegistryProvider } from './games-registry-context';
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

type RuntimeComponent =
  typeof import('./games-bootstrap-runtime').GamesBootstrapRuntime;

const GAMES_BOOTSTRAP_RUNTIME = deferredModule(
  () => import('./games-bootstrap-runtime')
);

function useLoadedBootstrapRuntime(
  ready: () => boolean,
  retryToken: () => number
) {
  const cachedRuntime = GAMES_BOOTSTRAP_RUNTIME.peek();
  const [loadedRuntime, setLoadedRuntime] = createSignal<{
    readonly Component: RuntimeComponent;
  } | null>(
    cachedRuntime === undefined
      ? null
      : { Component: cachedRuntime.GamesBootstrapRuntime }
  );
  const [attempt, setAttempt] = createSignal(0);
  let requested = false;
  let retryPending = false;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  createEffect(
    () => ({
      ready: ready(),
      mounted: loadedRuntime() !== null,
      retry: retryToken(),
      attempt: attempt(),
    }),
    ({ ready: isReady, mounted }) => {
      if (!isReady || mounted) return;
      const cached = GAMES_BOOTSTRAP_RUNTIME.peek();
      if (cached !== undefined) {
        setLoadedRuntime({ Component: cached.GamesBootstrapRuntime });
        return;
      }
      if (requested) {
        retryPending = true;
        return;
      }
      requested = true;
      retryPending = false;
      void GAMES_BOOTSTRAP_RUNTIME.load()
        .then((mod) => {
          requested = false;
          retryPending = false;
          if (!disposed) {
            setLoadedRuntime({ Component: mod.GamesBootstrapRuntime });
          }
        })
        .catch(() => {
          requested = false;
          if (!disposed && retryPending) {
            retryPending = false;
            setAttempt((count) => count + 1);
          }
        });
    }
  );
  return loadedRuntime;
}

function LazyGamesRuntimeMount(props: {
  readonly registry: GameRegistry | null;
  readonly retryToken: number;
  readonly onRuntime: (runtime: LoadedGamesRuntime) => void;
  readonly onCuePort: (port: GameCuePort | undefined) => void;
}): JSX.Element {
  const loadedRuntime = useLoadedBootstrapRuntime(
    () => props.registry !== null,
    () => props.retryToken
  );
  const readyEntry = () => {
    const entry = loadedRuntime();
    const registry = props.registry;
    return entry !== null && registry !== null
      ? { Component: entry.Component, registry }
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

export function DeferredGamesProvider(props: {
  readonly registry: DeferredGameRegistry;
  readonly children: JSX.Element;
}): JSX.Element {
  const source = untrack(() => props.registry);
  const [loaded, setLoaded] = createSignal<GameRegistry | null>(
    source.current()
  );
  const [runtime, setRuntime] = createSignal<LoadedGamesRuntime | null>(null);
  const [retryToken, setRetryToken] = createSignal(0);
  let activeCuePort: GameCuePort | undefined;
  const delegatingPort: GameCuePort = {
    play: (cue) => activeCuePort?.play(cue),
    feel: (cue) => activeCuePort?.feel?.(cue),
    ambience: (theme) => activeCuePort?.ambience?.(theme) ?? (() => undefined),
  };
  onCleanup(source.subscribe(() => setLoaded(source.current())));
  const ensureLoaded = (): void => {
    setRetryToken((count) => count + 1);
    void source.load().catch(() => undefined);
  };
  const spaceRoomModule = createMemo(() => runtime()?.spaceRoomModule);
  const clients = createMemo(() => loaded()?.clients ?? []);
  return (
    <EnsureGamesLoadedContext value={ensureLoaded}>
      <SpaceModuleProvider value={spaceRoomModule}>
        <GamesRegistryProvider value={clients}>
          <TurnGamesProvider
            rules={runtime()?.rules ?? EMPTY_TURN_GAMES}
            presentations={runtime()?.presentations ?? []}
          >
            <GameCuePortProvider port={delegatingPort}>
              <LazyGamesRuntimeMount
                registry={loaded()}
                retryToken={retryToken()}
                onRuntime={(next) => setRuntime(next)}
                onCuePort={(next) => {
                  activeCuePort = next;
                }}
              />
              {props.children}
            </GameCuePortProvider>
          </TurnGamesProvider>
        </GamesRegistryProvider>
      </SpaceModuleProvider>
    </EnsureGamesLoadedContext>
  );
}
