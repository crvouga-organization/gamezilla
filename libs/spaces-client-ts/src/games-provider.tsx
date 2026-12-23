import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, Show, untrack } from 'solid-js';
import type {
  DeferredGameRegistry,
  GameRegistry,
  GameRegistrySource,
} from './game-registry-source';
import {
  createDeferredGameRegistry,
  EnsureGamesLoadedContext,
  isDeferredGameRegistry,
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
  const deferred = isDeferredGameRegistry(source) ? source : null;
  const [loaded, setLoaded] = createSignal<GameRegistry | null>(
    deferred === null ? null : deferred.current()
  );
  if (deferred !== null) {
    onCleanup(deferred.subscribe(() => setLoaded(deferred.current())));
  }
  const ensureLoaded = (): void => {
    void deferred?.load().catch(() => undefined);
  };
  return (
    <Show
      when={deferred !== null}
      fallback={
        <GamesBootstrapFromPlugins
          games={isDeferredGameRegistry(source) ? [] : source.games}
          clients={isDeferredGameRegistry(source) ? [] : source.clients}
        >
          {props.children}
        </GamesBootstrapFromPlugins>
      }
    >
      <EnsureGamesLoadedContext value={ensureLoaded}>
        <GamesBootstrapFromPlugins
          games={loaded()?.games ?? []}
          clients={loaded()?.clients ?? []}
          ready={loaded() !== null}
        >
          {props.children}
        </GamesBootstrapFromPlugins>
      </EnsureGamesLoadedContext>
    </Show>
  );
}
