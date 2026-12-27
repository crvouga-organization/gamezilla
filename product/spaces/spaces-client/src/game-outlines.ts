import type { GameClientAction } from '@product/spaces-shared/game';
import { createContext, useContext } from 'solid-js';

export type GameOutline = {
  readonly id: string;
  readonly title: string;
  readonly players?: number | undefined;
  readonly bots: boolean;
  readonly family?: string | undefined;
  readonly mode?: { readonly game: string } | undefined;
  readonly actions?: readonly GameClientAction[] | undefined;
};

export const GameOutlinesContext = createContext<readonly GameOutline[]>([]);

export function useGameOutlines(): readonly GameOutline[] {
  return useContext(GameOutlinesContext);
}
