import type { AttemptLibrary } from '@libs/game-puzzle-shared-ts/attempt-library';
import type { ContentLibrary } from '@libs/game-puzzle-shared-ts/content-library';
import { ModerationProvider } from '@libs/moderation-client-ts/moderation-context';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import type {
  ContentPlace,
  ContentSection,
  ContentSubject,
} from '@libs/puzzle-draft-client-ts/content-places';
import {
  ContentGameProvider,
  ContentPlaceProvider,
} from '@libs/puzzle-draft-client-ts/game-context';
import { ContentLibraryProvider } from '@libs/puzzle-draft-client-ts/library-context';
import type { PuzzleContentClient } from '@libs/puzzle-draft-client-ts/puzzle-content-client';
import { useContentPages } from '@libs/puzzle-draft-client-ts/use-content-pages';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import type { MutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { MutationClientContext } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { createPuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import type { JSX } from '@solidjs/web';
import { createSignal, untrack } from 'solid-js';
import {
  COUNTING,
  COUNTING_CLIENT,
  COUNTING_CONTENT,
  countingLibrary,
} from './content-story-counting.example';
import {
  type StoryTables,
  storyAccount,
  storyEngine,
} from './content-story-engine.example';

type StoryLibrary = {
  readonly content: ContentLibrary;
  readonly play: AttemptLibrary;
};

/** Answers a write: nothing for saved, or why it was refused. */
export type StoryWrite = (
  name: string,
  args: unknown,
  update: (change: (now: StoryLibrary) => Partial<StoryLibrary>) => void
) => Promise<string | undefined> | string | undefined;

export type StoryPuzzleGameProps = {
  readonly content?: ContentLibrary | undefined;
  readonly play?: AttemptLibrary | undefined;
  readonly section?: ContentSection | undefined;
  readonly place?: ContentPlace | undefined;
  readonly subject?: ContentSubject | undefined;
  readonly client?: PuzzleContentClient | undefined;
  readonly kv?: Kv | undefined;
  readonly write?: StoryWrite | undefined;
  /** More of what the device holds, or is still reading. */
  readonly tables?: StoryTables | undefined;
  readonly open?: ((subject: ContentSubject) => void) | undefined;
  readonly children: () => JSX.Element;
};

export const NOTHING_PLAYED: AttemptLibrary = {
  attempts: [],
  positions: [],
  completions: [],
};

export const WRITE_REFUSED = 'The device could not save it. Try again.';

function storyWrites(
  write: StoryWrite | undefined,
  update: Parameters<StoryWrite>[2]
): MutationClient {
  return {
    query: async () => [],
    drain: async () => undefined,
    mutate: async (mutation, args) => {
      const refused = await write?.(mutation.name, args, update);
      return refused === undefined
        ? { ok: true, mutationId: 'story-write' }
        : {
            ok: false,
            failures: [
              { rule: 'storage', code: 'WRITE_FAILED', message: refused },
            ],
          };
    },
  };
}

const CATALOG = createPuzzleContentCatalog([
  { id: COUNTING, puzzleContent: COUNTING_CONTENT },
]);

function PuzzleGameState(
  props: StoryPuzzleGameProps & { readonly library: () => StoryLibrary }
): JSX.Element {
  const [place, open] = createSignal<ContentPlace>(
    untrack(() => props.place) ?? { screen: 'packs' }
  );
  const content = () => props.library().content;
  const play = () => props.library().play;
  const pages = useContentPages(
    content,
    play,
    () => props.subject ?? { kind: 'library' }
  );
  return (
    <ContentGameProvider
      value={{
        id: COUNTING,
        title: 'Counting',
        section: props.section ?? 'play',
        content: COUNTING_CONTENT,
        client: props.client ?? COUNTING_CLIENT,
        catalog: CATALOG,
        open: (subject) => props.open?.(subject),
        back: () => undefined,
        openPacks: () => props.open?.({ kind: 'library' }),
      }}
    >
      <ContentLibraryProvider
        value={{
          content,
          play,
          isLoading: () => false,
          isFetching: () => false,
          pages,
        }}
      >
        <ContentPlaceProvider value={{ place, open }}>
          {props.children()}
        </ContentPlaceProvider>
      </ContentLibraryProvider>
    </ContentGameProvider>
  );
}

/** The device a story runs on: its account, what it holds, and its writes. */
export function StoryDevice(props: {
  readonly tables: StoryTables;
  readonly kv?: Kv | undefined;
  readonly writes?: MutationClient | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  const engine = storyEngine({ tables: untrack(() => props.tables) });
  const writes =
    untrack(() => props.writes) ?? storyWrites(undefined, () => undefined);
  let id = 0;
  return (
    <ModerationProvider rules={shippedModerationRules()}>
      <SyncEngineProvider value={engine}>
        <SecureStorageStoreProvider value={storyAccount()}>
          <KvProvider value={untrack(() => props.kv) ?? new KvImplInMemory()}>
            <MutationClientContext value={writes}>
              <IdProvider
                createId={() => `story-id-${++id}`}
                random={() => 0.5}
              >
                {props.children}
              </IdProvider>
            </MutationClientContext>
          </KvProvider>
        </SecureStorageStoreProvider>
      </SyncEngineProvider>
    </ModerationProvider>
  );
}

/** One screen of the counting game over what this device has saved. */
export function StoryPuzzleGame(props: StoryPuzzleGameProps): JSX.Element {
  const [library, setLibrary] = createSignal<StoryLibrary>(
    untrack(() => ({
      content: props.content ?? countingLibrary(),
      play: props.play ?? NOTHING_PLAYED,
    }))
  );
  const writes = storyWrites(
    untrack(() => props.write),
    (change) => setLibrary((now) => ({ ...now, ...change(now) }))
  );
  const tables: StoryTables = {
    ...untrack(() => props.tables),
    puzzle_content_revisions: (values) =>
      library().content.revisions.filter((row) => values.includes(row.id)),
  };
  return (
    <StoryDevice tables={tables} kv={props.kv} writes={writes}>
      <PuzzleGameState
        library={library}
        section={props.section}
        place={props.place}
        subject={props.subject}
        client={props.client}
        open={props.open}
      >
        {props.children}
      </PuzzleGameState>
    </StoryDevice>
  );
}
