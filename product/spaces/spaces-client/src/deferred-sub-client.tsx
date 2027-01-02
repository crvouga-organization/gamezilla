import type { SubClient } from '@product/app-module-client/client';
import type { SpaceModeOutline } from '@product/spaces-shared/space-mode';
import { DeferredGamesProvider } from './deferred-games-provider';
import type { DeferredGameRegistry, GameOutline } from './game-registry-source';
import { buildSpacesSubClient } from './spaces-client-factory';

export function createDeferredSpacesClient(options: {
  readonly registry: DeferredGameRegistry;
  readonly outlines?: readonly GameOutline[] | undefined;
  readonly modeOutlines?: readonly SpaceModeOutline[] | undefined;
}): SubClient {
  return buildSpacesSubClient({
    registry: options.registry,
    loadRegistry: () => options.registry.load(),
    outlines: options.outlines,
    modeOutlines: options.modeOutlines,
    GamesProvider: DeferredGamesProvider,
  });
}
