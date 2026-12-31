import { createContext, useContext } from 'solid-js';

export type LessonOffer = {
  readonly learned: () => boolean;
  readonly ready: () => boolean;
  readonly open: (position?: string) => void;
};

export const LessonOfferContext = createContext<LessonOffer | null>(null);

export function useLessonOffer(): LessonOffer | null {
  return useContext(LessonOfferContext);
}
