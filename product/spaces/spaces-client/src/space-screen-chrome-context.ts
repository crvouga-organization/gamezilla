import { createContext } from 'solid-js';
import type { SpaceScreenChromeValue } from './space-screen-chrome';

export const SpaceScreenChromeContext =
  createContext<SpaceScreenChromeValue | null>(null);

export const SpaceLiveNoticeContext = createContext(false);
