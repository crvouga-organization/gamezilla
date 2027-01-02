import {
  buildSpaceModeCatalog,
  collectGameSpaceModes,
  createSpaceModeRegistry,
  type SpaceModeCatalog,
  type SpaceModeDefinition,
  type SpaceModeOutline,
  type SpaceModeRegistry,
} from '@product/spaces-shared/space-mode';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  type ParentProps,
  useContext,
} from 'solid-js';
import { type GameOutline, useGameOutlines } from './game-registry-source';
import { useGamesRegistry } from './games-registry-context';

const EMPTY_MODES: readonly SpaceModeDefinition[] = [];
const EMPTY_OUTLINES: readonly SpaceModeOutline[] = [];

const SpaceModesContext = createContext<
  Accessor<readonly SpaceModeDefinition[]>
>(() => EMPTY_MODES);

export const SpaceModeOutlinesContext =
  createContext<readonly SpaceModeOutline[]>(EMPTY_OUTLINES);

function useSpaceModeOutlines(): readonly SpaceModeOutline[] {
  return useContext(SpaceModeOutlinesContext);
}

export function SpaceModesProvider(
  props: ParentProps<{ readonly value: readonly SpaceModeDefinition[] }>
): JSX.Element {
  return (
    <SpaceModesContext value={() => props.value}>
      {props.children}
    </SpaceModesContext>
  );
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
