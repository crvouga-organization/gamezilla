import type { SubClient } from '@product/app-module-client/client';
import { DeferredGamesProvider } from './deferred-games-provider';
import type { GameOutline } from './game-outlines';
import type { DeferredGameRegistry } from './game-registry-source';
import { buildSpacesSubClient } from './spaces-client-factory';

export function createDeferredSpacesClient(options: {
  readonly registry: DeferredGameRegistry;
  readonly outlines?: readonly GameOutline[] | undefined;
}): SubClient {
  return buildSpacesSubClient({
    registry: options.registry,
    loadRegistry: () => options.registry.load(),
    outlines: options.outlines,
    GamesProvider: DeferredGamesProvider,
  });
}
