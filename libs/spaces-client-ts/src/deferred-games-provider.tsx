import { deferredModule } from '@pkgs/async-root-client-ts/deferred-component';
import {
  type GameCuePort,
  GameCuePortProvider,
  TurnGamesProvider,
} from '@pkgs/turn-game-client-ts/turn-games-context';
import type { TurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, onCleanup, Show, untrack } from 'solid-js';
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

function LazyGamesRuntimeMount(props: {
  readonly registry: GameRegistry | null;
  readonly retryToken: number;
  readonly onRuntime: (runtime: LoadedGamesRuntime) => void;
  readonly onCuePort: (port: GameCuePort | undefined) => void;
}): JSX.Element {
  const [Runtime, setRuntime] = createSignal<RuntimeComponent | null>(null);
  let requested = false;
  createEffect(
    () => ({ ready: props.registry !== null, retry: props.retryToken }),
    ({ ready }) => {
      if (!ready || requested || Runtime() !== null) return;
      requested = true;
      void GAMES_BOOTSTRAP_RUNTIME.load()
        .then((mod) => {
          setRuntime(() => mod.GamesBootstrapRuntime);
        })
        .catch(() => {
          requested = false;
        });
    }
  );
  const readyEntry = () => {
    const Component = Runtime();
    const registry = props.registry;
    return Component !== null && registry !== null
      ? { Component, registry }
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
  return (
    <EnsureGamesLoadedContext value={ensureLoaded}>
      <SpaceModuleProvider value={() => runtime()?.spaceRoomModule}>
        <GamesRegistryProvider value={loaded()?.clients ?? []}>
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
