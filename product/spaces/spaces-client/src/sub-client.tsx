import type { SubClient } from '@product/app-module-client/client';
import {
  AppGamesProvider,
  type GameRegistrySource,
  isDeferredGameRegistry,
} from './games-provider';
import { buildSpacesSubClient } from './spaces-client-factory';

export function createSpacesClient(options: {
  readonly registry: GameRegistrySource;
}): SubClient {
  const registry = options.registry;
  return buildSpacesSubClient({
    registry,
    loadRegistry: () =>
      isDeferredGameRegistry(registry) ? registry.load() : Promise.resolve(),
    GamesProvider: AppGamesProvider,
  });
}
