import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, onSettled } from 'solid-js';
import {
  PuzzlePacksHomeScreenView,
  type PuzzlePacksHomeScreenViewProps,
  type PuzzlePacksLibraryEdition,
} from './puzzle-packs-home-screen-view';
import {
  COUNTING_STARTER,
  LIBRARY_STORY_ARGS,
} from './puzzle-packs-library-story.example';

const PAGE_SIZE = 12;
const PUBLISHED_PAGES = 3;

const STARTER_TITLES = [
  'Nine squares',
  'Panorama',
  'Ten squares',
  'Winding roads',
  'Skyline',
  'Eleven squares',
  'Twelve squares',
  'Crowded harbor',
  'Grand weave',
  'Marathon',
] as const;

export const MANY_STARTER_PACKS: readonly PuzzlePacksLibraryEdition[] = [
  ...STARTER_TITLES.map((title, index) => ({
    ...COUNTING_STARTER,
    id: `bundled-many-${index}`,
    document_id: `bundled-many-${index}`,
    title,
    progress: { completed: 0, total: 32 },
  })),
  ...Array.from({ length: 12 }, (_, index) => ({
    ...COUNTING_STARTER,
    id: `bundled-grid-${index}`,
    document_id: `bundled-grid-${index}`,
    title: `Grid ${index + 4}×${index + 4}`,
    progress: { completed: 0, total: 32 },
  })),
];

function publishedPage(page: number): readonly PuzzlePacksLibraryEdition[] {
  return Array.from({ length: PAGE_SIZE }, (_, index) => {
    const number = page * PAGE_SIZE + index + 1;
    return {
      id: `7c1e0a00-0000-4000-8000-${String(number).padStart(12, '0')}`,
      document_id: `published-${number}`,
      kind: 'puzzle' as const,
      title: `Count to ${number}`,
      description: '',
      difficulty: number % 2 === 0 ? 'Easy' : 'Medium',
      preview: `target:${number}`,
    };
  });
}

type PagingProps = Pick<
  PuzzlePacksHomeScreenViewProps,
  'published' | 'syncing' | 'more' | 'onMorePublished'
>;

function ManyPacksLibrary(props: PagingProps): JSX.Element {
  return (
    <PuzzlePacksHomeScreenView
      status={LIBRARY_STORY_ARGS.status}
      place={LIBRARY_STORY_ARGS.place}
      onOpen={LIBRARY_STORY_ARGS.onOpen}
      title={LIBRARY_STORY_ARGS.title}
      create={LIBRARY_STORY_ARGS.create}
      canCreatePuzzle={LIBRARY_STORY_ARGS.canCreatePuzzle}
      onCreate={LIBRARY_STORY_ARGS.onCreate}
      drafts={LIBRARY_STORY_ARGS.drafts}
      attempts={LIBRARY_STORY_ARGS.attempts}
      playtests={LIBRARY_STORY_ARGS.playtests}
      renderPreview={LIBRARY_STORY_ARGS.renderPreview}
      syncing={props.syncing}
      onOpenEdition={LIBRARY_STORY_ARGS.onOpenEdition}
      onPlay={LIBRARY_STORY_ARGS.onPlay}
      onOpenDraft={LIBRARY_STORY_ARGS.onOpenDraft}
      onOpenAttempt={LIBRARY_STORY_ARGS.onOpenAttempt}
      onMoreOwned={LIBRARY_STORY_ARGS.onMoreOwned}
      onMoreAttempts={LIBRARY_STORY_ARGS.onMoreAttempts}
      bundledPacks={MANY_STARTER_PACKS}
      published={props.published}
      more={props.more}
      onMorePublished={props.onMorePublished}
    />
  );
}

export function PagedPacksExample(): JSX.Element {
  const [pages, setPages] = createSignal(1);
  const published = createMemo(() =>
    Array.from({ length: pages() }, (_, page) => publishedPage(page)).flat()
  );
  return (
    <ManyPacksLibrary
      syncing={LIBRARY_STORY_ARGS.syncing}
      published={published()}
      more={{
        owned: false,
        attempts: false,
        published: pages() < PUBLISHED_PAGES,
      }}
      onMorePublished={() => setPages((count) => count + 1)}
    />
  );
}

export function NextPagePacksExample(): JSX.Element {
  const [syncing, setSyncing] = createSignal(false);
  onSettled(() => {
    setSyncing(true);
  });
  return (
    <ManyPacksLibrary
      syncing={syncing()}
      published={[]}
      more={{ owned: false, attempts: false, published: false }}
      onMorePublished={LIBRARY_STORY_ARGS.onMorePublished}
    />
  );
}
