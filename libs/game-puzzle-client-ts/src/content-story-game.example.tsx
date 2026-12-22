import { AuthClientProvider } from '@libs/auth-client-ts/auth-client-provider';
import { AuthModalsProvider } from '@libs/auth-client-ts/auth-modals-provider';
import { ConfigServiceProvider } from '@libs/auth-client-ts/config-service-context';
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
import { ClockProvider, useClockContext } from '@pkgs/clock-client-ts/solid';
import { ClipboardProvider } from '@pkgs/device-client-ts/solid';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { LoggerProvider } from '@pkgs/logger-client-ts/solid';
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
} from './content-story-counting.example';
import { countingLibrary } from './content-story-editions.example';
import {
  STORY_ME,
  STORY_NOW,
  type StoryTables,
  storyAccount,
  storyEngine,
} from './content-story-engine.example';

type StoryLibrary = {
  readonly content: ContentLibrary;
  readonly play: AttemptLibrary;
};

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

type StoryLogger = Parameters<typeof LoggerProvider>[0]['value'];

const quietLogger: StoryLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => quietLogger,
};

type AuthPort = Parameters<typeof AuthClientProvider>[0]['port'];

function storyAuth(): AuthPort {
  const snapshot = {
    session: {
      externalUserId: STORY_ME,
      accountId: STORY_ME,
      email: null,
      expiresAt: null,
      authenticatedAt: new Date(0),
    },
    isHydrated: true,
    error: null,
  };
  const done = async () => undefined;
  return {
    provider: 'story',
    session: {
      getSnapshot: () => snapshot,
      subscribe: () => () => undefined,
      refresh: done,
    },
    signIn: done,
    requestEmailLink: done,
    signInWithEmailLink: done,
    signOut: done,
    signOutEverywhere: done,
    listIdentities: async () => [],
    prepareLink: done,
    linkProvider: done,
    unlinkProvider: async () => [],
    createSeparateAccount: done,
    getFreshToken: async () => null,
  };
}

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
    <LoggerProvider value={quietLogger}>
      <ConfigServiceProvider value={{ getApiUrl: () => '' }}>
        <ModerationProvider rules={shippedModerationRules()}>
          <SyncEngineProvider value={engine}>
            <AuthClientProvider port={storyAuth()}>
              <SecureStorageStoreProvider value={storyAccount()}>
                <KvProvider
                  value={untrack(() => props.kv) ?? new KvImplInMemory()}
                >
                  <MutationClientContext value={writes}>
                    <IdProvider
                      createId={() => `story-id-${++id}`}
                      random={() => 0.5}
                    >
                      <ClipboardProvider
                        value={{ writeText: async () => undefined }}
                      >
                        <AuthModalsProvider>
                          {props.children}
                        </AuthModalsProvider>
                      </ClipboardProvider>
                    </IdProvider>
                  </MutationClientContext>
                </KvProvider>
              </SecureStorageStoreProvider>
            </AuthClientProvider>
          </SyncEngineProvider>
        </ModerationProvider>
      </ConfigServiceProvider>
    </LoggerProvider>
  );
}

export function StoryToday(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const outer = useClockContext();
  const running = untrack(() => outer.clock);
  const started = running.now();
  const clock = { now: () => STORY_NOW + running.now() - started };
  return (
    <ClockProvider
      clock={clock}
      timers={outer.timers}
      frame={outer.frame}
      visibility={outer.visibility}
    >
      {props.children}
    </ClockProvider>
  );
}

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
    <StoryToday>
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
    </StoryToday>
  );
}
