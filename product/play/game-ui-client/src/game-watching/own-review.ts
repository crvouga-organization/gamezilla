import { createContext } from 'solid-js';

export const OwnReview = createContext<{
  readonly offer: (open: () => void) => () => void;
  readonly begin: () => () => void;
} | null>(null);
