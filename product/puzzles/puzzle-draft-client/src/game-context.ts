import { defineContext } from '@platform/solid-context-client/define-context';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import type { PuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import type { Accessor } from 'solid-js';
import type {
  ContentPlace,
  ContentSection,
  ContentSubject,
} from './content-places';
import type { PuzzlePacksClient } from './puzzle-packs-client';

export type ContentGame = {
  readonly id: string;
  readonly title: string;
  readonly content: PuzzlePacks;
  readonly client: PuzzlePacksClient;
  readonly catalog: PuzzlePacksCatalog;
  readonly section: ContentSection;
  readonly open: (subject: ContentSubject) => void;
  readonly back: () => void;
  readonly openPacks?: () => void;
};

const ContentGameContext = defineContext<ContentGame>('PuzzlePacksGame');
export const ContentGameProvider = ContentGameContext.Provider;
export const useContentGame = ContentGameContext.use;

type ContentPlaceNavigation = {
  readonly place: Accessor<ContentPlace>;
  readonly open: (place: ContentPlace) => void;
};

const ContentPlaceContext =
  defineContext<ContentPlaceNavigation>('PuzzleContentPlace');
export const ContentPlaceProvider = ContentPlaceContext.Provider;
export const useContentPlace = ContentPlaceContext.use;
