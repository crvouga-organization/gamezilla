import { defineContext } from '@platform/solid-context-client/define-context';
import type { AttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import type { PuzzlePacksLibrary } from '@product/game-puzzle-shared/puzzle-packs-library';
import type { Accessor } from 'solid-js';
import type { ContentPages } from './use-content-pages';

export type PuzzlePacksLibraryState = {
  readonly content: Accessor<PuzzlePacksLibrary>;
  readonly play: Accessor<AttemptLibrary>;
  readonly isLoading: Accessor<boolean>;
  readonly isFetching: Accessor<boolean>;
  /** The game's own packs were on the device already when the screen opened. */
  readonly packsStored?: Accessor<boolean> | undefined;
  readonly pages: ContentPages;
};
const LibraryContext =
  defineContext<PuzzlePacksLibraryState>('PuzzlePacksLibrary');
export const PuzzlePacksLibraryProvider = LibraryContext.Provider;
export const usePuzzlePacksLibraryState = LibraryContext.use;
