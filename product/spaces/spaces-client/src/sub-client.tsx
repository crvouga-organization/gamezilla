import type { SubClient } from '@product/app-module-client/client';
import type { SpaceModeOutline } from '@product/spaces-shared/space-mode';
import type { GameOutline } from './game-registry-source';
import {
  AppGamesProvider,
  type GameRegistrySource,
  isDeferredGameRegistry,
} from './games-provider';
import { buildSpacesSubClient } from './spaces-client-factory';

export function createSpacesClient(options: {
  readonly registry: GameRegistrySource;
  readonly outlines?: readonly GameOutline[] | undefined;
  readonly modeOutlines?: readonly SpaceModeOutline[] | undefined;
}): SubClient {
  const registry = options.registry;
  return buildSpacesSubClient({
    registry,
    loadRegistry: () =>
      isDeferredGameRegistry(registry) ? registry.load() : Promise.resolve(),
    outlines: options.outlines,
    modeOutlines: options.modeOutlines,
    GamesProvider: AppGamesProvider,
  });
}
