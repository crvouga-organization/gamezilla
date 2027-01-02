import type {
  SpaceModeDefinition,
  SpaceModeOutline,
} from '@product/spaces-shared/space-mode';
import type { JSX } from '@solidjs/web';
import { type Accessor, createContext, type ParentProps } from 'solid-js';

// Kept apart from space-modes-context so the opening screen can provide
// modes without loading the mode catalog it never reads.
const EMPTY_MODES: readonly SpaceModeDefinition[] = [];
const EMPTY_OUTLINES: readonly SpaceModeOutline[] = [];

export const SpaceModesContext = createContext<
  Accessor<readonly SpaceModeDefinition[]>
>(() => EMPTY_MODES);

export const SpaceModeOutlinesContext =
  createContext<readonly SpaceModeOutline[]>(EMPTY_OUTLINES);

export function SpaceModesProvider(
  props: ParentProps<{ readonly value: readonly SpaceModeDefinition[] }>
): JSX.Element {
  return (
    <SpaceModesContext value={() => props.value}>
      {props.children}
    </SpaceModesContext>
  );
}
