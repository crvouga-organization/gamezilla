import type { JSX } from '@solidjs/web';
import { createContext } from 'solid-js';

export const SearchWarmUpContext = createContext<{
  readonly gameId: string;
  readonly render: (close: () => void) => JSX.Element;
} | null>(null);
