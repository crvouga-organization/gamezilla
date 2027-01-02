import {
  buildSpaceModeCatalog,
  collectGameSpaceModes,
  createSpaceModeRegistry,
  type SpaceModeCatalog,
  type SpaceModeDefinition,
  type SpaceModeOutline,
  type SpaceModeRegistry,
} from '@product/spaces-shared/space-mode';
import { type Accessor, createMemo, useContext } from 'solid-js';
import { type GameOutline, useGameOutlines } from './game-registry-source';
import { useGamesRegistry } from './games-registry-context';
import {
  SpaceModeOutlinesContext,
  SpaceModesContext,
} from './space-modes-provider';

export {
  SpaceModeOutlinesContext,
  SpaceModesProvider,
} from './space-modes-provider';

function useSpaceModeOutlines(): readonly SpaceModeOutline[] {
  return useContext(SpaceModeOutlinesContext);
}

function useSpaceModesRegistry(): Accessor<
  SpaceModeRegistry<SpaceModeDefinition>
> {
  const games = useGamesRegistry();
  const explicit = useContext(SpaceModesContext);
  return createMemo(() => collectGameSpaceModes(games, explicit()));
}

export function useSpaceModeCatalog(): Accessor<SpaceModeCatalog> {
  const games = useGamesRegistry();
  const registry = useSpaceModesRegistry();
  return createMemo(() => buildSpaceModeCatalog(registry(), games));
}

export function useSpaceModeOutlineCatalog(): Accessor<
  SpaceModeCatalog<SpaceModeOutline, GameOutline>
> {
  const outlines = useGameOutlines();
  const modeOutlines = useSpaceModeOutlines();
  const registry = createMemo(() => createSpaceModeRegistry(modeOutlines));
  return createMemo(() => buildSpaceModeCatalog(registry(), outlines));
}
