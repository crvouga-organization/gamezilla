import type { AttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import type { ContentLibrary } from '@product/game-puzzle-shared/content-library';
import { defineContext } from '@platform/solid-context-client/define-context';
import type { Accessor } from 'solid-js';
import type { ContentPages } from './use-content-pages';

export type ContentLibraryState = {
  readonly content: Accessor<ContentLibrary>;
  readonly play: Accessor<AttemptLibrary>;
  readonly isLoading: Accessor<boolean>;
  readonly isFetching: Accessor<boolean>;
  readonly pages: ContentPages;
};
const LibraryContext = defineContext<ContentLibraryState>(
  'PuzzleContentLibrary'
);
export const ContentLibraryProvider = LibraryContext.Provider;
export const useContentLibraryState = LibraryContext.use;
