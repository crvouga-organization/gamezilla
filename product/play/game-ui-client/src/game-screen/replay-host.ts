import { createContext } from 'solid-js';

export const ReplayHost = createContext<{
  readonly active: () => boolean;
  readonly register: () => () => void;
} | null>(null);
