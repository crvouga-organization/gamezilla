import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, untrack } from 'solid-js';
import type {
  DeferredGameRegistry,
  GameRegistry,
  GameRegistrySource,
} from './game-registry-source';
import {
  createDeferredGameRegistry,
  EnsureGamesLoadedContext,
  isDeferredGameRegistry,
  useGamesOnRequest,
} from './game-registry-source';
import { GamesBootstrapFromPlugins } from './games-bootstrap-from-plugins';

export {
  createDeferredGameRegistry,
  type DeferredGameRegistry,
  type GameRegistry,
  type GameRegistrySource,
  isDeferredGameRegistry,
};

/** The composition root supplies the registry eagerly or via a deferred loader. */
export function AppGamesProvider(props: {
  readonly registry: GameRegistrySource;
  readonly children: JSX.Element;
}): JSX.Element {
  const source = untrack(() => props.registry);
  if (!isDeferredGameRegistry(source)) {
    return (
      <GamesBootstrapFromPlugins
        games={source.games}
        clients={source.clients}
        modes={source.modes}
      >
        {props.children}
      </GamesBootstrapFromPlugins>
    );
  }
  const [loaded, setLoaded] = createSignal<GameRegistry | null>(
    source.current()
  );
  onCleanup(source.subscribe(() => setLoaded(source.current())));
  const games = useGamesOnRequest(source);
  return (
    <EnsureGamesLoadedContext value={games.request}>
      <GamesBootstrapFromPlugins
        games={loaded()?.games ?? []}
        clients={loaded()?.clients ?? []}
        modes={loaded()?.modes}
        ready={loaded() !== null}
      >
        {props.children}
      </GamesBootstrapFromPlugins>
    </EnsureGamesLoadedContext>
  );
}
