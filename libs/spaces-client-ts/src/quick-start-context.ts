import { createContext, useContext } from 'solid-js';
import type { QuickPlayKind } from './space-routes';

export type QuickStart = {
  readonly wants: (kind: QuickPlayKind) => boolean;
  readonly settle: () => void;
};

const NOTHING_WAITS: QuickStart = {
  wants: () => false,
  settle: () => undefined,
};

export const QuickStartContext = createContext<QuickStart>(NOTHING_WAITS);

export function useQuickStart(): QuickStart {
  return useContext(QuickStartContext);
}
